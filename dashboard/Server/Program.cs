using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.FileProviders;
using Microsoft.IdentityModel.Tokens;
using System.IO.Compression;
using System.Text.RegularExpressions;
using System.Threading.RateLimiting;

var builder = WebApplication.CreateBuilder(args);
var demo = Environment.GetEnvironmentVariable("DESK_DEMO") == "1";
var key = new SymmetricSecurityKey(Environment.GetEnvironmentVariable("DESK_KEY") is string secret ? Convert.FromBase64String(secret) : RandomNumberGenerator.GetBytes(32));
var store = new Store(Environment.GetEnvironmentVariable("DESK_POSTGRES"));
var hasher = new PasswordHasher<string>();
if (!demo)
{
    store.Init();
    foreach (var role in new[] { "Admin", "Manager" })
        if (Environment.GetEnvironmentVariable("DESK_" + role.ToUpperInvariant()) is string pass && pass.Length >= 12)
            store.Register(role.ToLowerInvariant(), hasher.HashPassword(role, pass), role);
}
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o =>
{
    o.TokenValidationParameters = new TokenValidationParameters { ValidIssuer = "desk", ValidAudience = "desk", IssuerSigningKey = key, ValidateIssuerSigningKey = true, ValidateLifetime = true, ClockSkew = TimeSpan.Zero };
    o.Events = new JwtBearerEvents { OnMessageReceived = c => { c.Token = c.Request.Cookies["desk"]; return Task.CompletedTask; } };
});
builder.Services.AddAuthorization();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();
builder.Services.AddSignalR();
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = 429;
    o.AddPolicy("login", ctx => RateLimitPartition.GetFixedWindowLimiter(ctx.Connection.RemoteIpAddress?.ToString() ?? "", _ => new FixedWindowRateLimiterOptions { PermitLimit = 12, Window = TimeSpan.FromMinutes(1) }));
});
var app = builder.Build();
var root = Environment.GetEnvironmentVariable("DESK_FILES") ?? Path.GetFullPath("../../conversation", builder.Environment.ContentRootPath);
var seed = JsonSerializer.Deserialize<List<Ticket>>(File.ReadAllText(Path.Combine(root, "data.json")), JsonSerializerOptions.Web)!;
if (!demo)
{
    app.UseStaticFiles(new StaticFileOptions { FileProvider = new PhysicalFileProvider(root), RequestPath = "/conversation" });
    app.MapGet("/", () => Results.Redirect("/conversation/index.html"));
    app.UseSwagger(); app.UseSwaggerUI();
    app.MapHub<DeskHub>("/events").RequireAuthorization();
}
app.UseRateLimiter();
app.UseAuthentication(); app.UseAuthorization();
app.Use(async (ctx, next) =>
{
    ctx.Response.Headers.CacheControl = "no-store";
    if (ctx.Request.Path.StartsWithSegments("/api") && ctx.Request.Method != "GET" && ctx.Request.Headers["X-Desk"] != "1") { ctx.Response.StatusCode = 403; return; }
    await next();
});
CookieOptions Options(HttpContext c) => new() { HttpOnly = true, Secure = demo || c.Request.IsHttps, SameSite = SameSiteMode.Strict, Path = "/api", MaxAge = TimeSpan.FromHours(8) };
IResult Login(HttpContext c, string username, string role)
{
    var token = new JwtSecurityToken("desk", "desk", [new Claim(ClaimTypes.Name, username), new Claim(ClaimTypes.Role, role)], expires: DateTime.UtcNow.AddHours(8), signingCredentials: new SigningCredentials(key, SecurityAlgorithms.HmacSha256));
    var opts = Options(c); opts.Path = "/";
    c.Response.Cookies.Append("desk", new JwtSecurityTokenHandler().WriteToken(token), opts);
    return Results.Ok(new { username, role });
}
app.MapGet("/api/info", (HttpContext c) => new { demo, username = c.User.Identity?.Name, role = c.User.FindFirstValue(ClaimTypes.Role), engine = "ASP.NET Core" });
if (demo)
{
    app.MapPost("/api/demo/{role}", (HttpContext c, string role) => role is "Admin" or "Manager" or "Agent" ? Login(c, "demo", role) : Results.BadRequest());
}
else
{
    app.MapPost("/api/auth/{action}", (HttpContext c, string action, Credentials input) =>
    {
        var name = input.Username?.Trim().ToLowerInvariant() ?? "";
        if (!Regex.IsMatch(name, "^[a-z0-9_]{3,32}$") || input.Password is not { Length: >= 12 and <= 128 }) return Results.BadRequest();
        if (action == "register" && (name is "admin" or "manager" || !store.Register(name, hasher.HashPassword(name, input.Password), "Agent"))) return Results.Conflict();
        if (action is not ("login" or "register") || store.Find(name) is not { } account || hasher.VerifyHashedPassword(name, account.hash, input.Password) == PasswordVerificationResult.Failed) return Results.Unauthorized();
        return Login(c, name, account.role);
    }).RequireRateLimiting("login");
}
app.MapPost("/api/logout", (HttpContext c) => { c.Response.Cookies.Delete("desk", new CookieOptions { Path = "/" }); return Results.NoContent(); });
Board Read(HttpContext c)
{
    if (!demo) return store.Load();
    if (c.Request.Cookies["desk_board"] is not string cookie) return Board.Empty;
    var parts = cookie.Split('.');

    if (parts.Length != 2 || !CryptographicOperations.FixedTimeEquals(System.Text.Encoding.ASCII.GetBytes(Sign(parts[0])), System.Text.Encoding.ASCII.GetBytes(parts[1]))) return Board.Empty;
    using var stream = new BrotliStream(new MemoryStream(Base64UrlEncoder.DecodeBytes(parts[0])), CompressionMode.Decompress);
    return JsonSerializer.Deserialize<Board>(stream)!;
}
string Sign(string value) => Base64UrlEncoder.Encode(HMACSHA256.HashData(key.Key, System.Text.Encoding.ASCII.GetBytes("board:" + value)));
object View(Board b) => new { b.Revision, rows = b.Apply(seed), b.History };
app.MapGet("/api/tickets", (HttpContext c) => View(Read(c))).RequireAuthorization();
async Task<IResult> EditBoard(HttpContext c, Edit input, int id, IHubContext<DeskHub> hub)
{
    var b = Read(c);
    if (b.Revision != input.Revision) return Results.Conflict();
    var role = c.User.FindFirstValue(ClaimTypes.Role)!;
    var action = "Sıfırlandı";
    var next = b with { Revision = b.Revision + 1 };
    if (c.Request.Method == "POST")
    {
        if (input.Subject?.Trim() is not { Length: >= 3 and <= 60 } subject || input.Message?.Trim() is not { Length: >= 3 and <= 180 } message || b.Added.Count >= (demo ? 5 : 250)) return Results.BadRequest();
        id = 2000 + next.Revision;
        next.Added.Insert(0, new Ticket(id, "Demo M.", subject, message, "Yanıt bekleniyor", 3, 14, "23:59", "Canlı sohbet", false, 0, ""));
        action = "Oluşturuldu";
    }
    else if (c.Request.Method == "DELETE" && id == 0)
    {
        if (role != "Admin") return Results.Forbid();
        next = Board.Empty with { Revision = next.Revision };
    }
    else
    {
        var t = b.Apply(seed).FirstOrDefault(t => t.Id == id);
        if (t == null) return Results.NotFound();
        bool remove = c.Request.Method == "DELETE";
        if ((remove && role != "Admin") || (input.Owner != null && role == "Agent")) return Results.Forbid();
        if (!remove && input.Owner == null && input.Closed == null) return Results.BadRequest();
        if (input.Owner is not (null or "" or "Deniz" or "Ekin" or "Can")) return Results.BadRequest();
        next.Changes.RemoveAll(x => x.Id == id);
        if (remove && next.Added.RemoveAll(x => x.Id == id) > 0) { }
        else next.Changes.Add(new Change(id, input.Closed ?? t.Closed, input.Owner ?? t.Owner, remove));
        action = remove ? "Silindi" : input.Owner != null ? (input.Owner == "" ? "Atama kaldırıldı" : input.Owner + " atandı") : input.Closed == true ? "Çözüldü" : "Yeniden açıldı";
    }
    next.History.Insert(0, new Event(id, action, role, DateTimeOffset.UtcNow.ToUnixTimeSeconds()));
    next = next with { History = next.History.Take(15).ToList() };
    if (demo)
    {
        using var ms = new MemoryStream();
        using (var z = new BrotliStream(ms, CompressionLevel.Fastest, true)) JsonSerializer.Serialize(z, next);
        var body = Base64UrlEncoder.Encode(ms.ToArray());
        if (body.Length > 3400) return Results.StatusCode(413);
        c.Response.Cookies.Append("desk_board", body + "." + Sign(body), Options(c));
    }
    else
    {
        if (!store.Save(next, b.Revision)) return Results.Conflict();
        await hub.Clients.All.SendAsync("revision", next.Revision);
    }
    return Results.Ok(View(next));
}
app.MapPost("/api/tickets", (HttpContext c, Edit input, IHubContext<DeskHub> hub) => EditBoard(c, input, 0, hub)).RequireAuthorization();
app.MapPatch("/api/tickets/{id:int}", (HttpContext c, int id, Edit input, IHubContext<DeskHub> hub) => EditBoard(c, input, id, hub)).RequireAuthorization();
app.MapDelete("/api/tickets/{id:int}", (HttpContext c, int id, int revision, IHubContext<DeskHub> hub) => EditBoard(c, new Edit(revision), id, hub)).RequireAuthorization();
app.Run();
public class DeskHub : Hub { }
public partial class Program { }
