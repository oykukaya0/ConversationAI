using Microsoft.AspNetCore.Mvc.Testing;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

public class ApiTests
{
    private static HttpClient Client(WebApplicationFactory<Program> app)
    {
        var c=app.CreateClient(new(){BaseAddress=new Uri("https://localhost")});
        c.DefaultRequestHeaders.Add("X-Desk","1");
        return c;
    }
    [Fact]
    public async Task DemoPermissionsAndLifecycle()
    {
        Environment.SetEnvironmentVariable("DESK_DEMO","1");
        using var app=new WebApplicationFactory<Program>();
        using var c=Client(app);
        Assert.Equal(HttpStatusCode.Unauthorized,(await c.GetAsync("/api/tickets")).StatusCode);
        (await c.PostAsync("/api/demo/Agent",null)).EnsureSuccessStatusCode();
        var rows=await c.GetFromJsonAsync<JsonElement>("/api/tickets");
        Assert.Equal(36,rows.GetProperty("rows").GetArrayLength());
        (await c.PostAsJsonAsync("/api/tickets",new{revision=0,subject="Test",message="Deneme mesajı"})).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Forbidden,(await c.PatchAsJsonAsync("/api/tickets/2001",new{revision=1,owner="Ekin"})).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await c.DeleteAsync("/api/tickets/2001?revision=1")).StatusCode);
        (await c.PostAsync("/api/demo/Manager",null)).EnsureSuccessStatusCode();
        (await c.PatchAsJsonAsync("/api/tickets/2001",new{revision=1,owner="Ekin"})).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Conflict,(await c.PatchAsJsonAsync("/api/tickets/2001",new{revision=1,closed=true})).StatusCode);
        (await c.PostAsync("/api/demo/Admin",null)).EnsureSuccessStatusCode();
        (await c.DeleteAsync("/api/tickets/2001?revision=2")).EnsureSuccessStatusCode();
        var updated=await c.GetFromJsonAsync<JsonElement>("/api/tickets");
        Assert.Equal(3,updated.GetProperty("revision").GetInt32());
    }
    [Fact]
    public async Task SqlAccountAndPersistence()
    {
        Environment.SetEnvironmentVariable("DESK_DEMO","0");
        string name="agent"+Guid.NewGuid().ToString("N")[..10];
        var creds=new{username=name,password=Guid.NewGuid().ToString()};
        using(var app=new WebApplicationFactory<Program>()){
            using var c=Client(app);
            (await c.PostAsJsonAsync("/api/auth/register",creds)).EnsureSuccessStatusCode();
            var b=await c.GetFromJsonAsync<JsonElement>("/api/tickets");
            (await c.PatchAsJsonAsync("/api/tickets/1048",new{revision=b.GetProperty("revision").GetInt32(),closed=true})).EnsureSuccessStatusCode();
            (await c.PostAsync("/api/logout",null)).EnsureSuccessStatusCode();
            Assert.Equal(HttpStatusCode.Unauthorized,(await c.GetAsync("/api/tickets")).StatusCode);
        }
        using var other=new WebApplicationFactory<Program>();
        using var client=Client(other);
        (await client.PostAsJsonAsync("/api/auth/login",creds)).EnsureSuccessStatusCode();
        var saved=await client.GetFromJsonAsync<JsonElement>("/api/tickets");
        Assert.True(saved.GetProperty("rows")[0].GetProperty("closed").GetBoolean());
        (await client.GetAsync("/swagger/v1/swagger.json")).EnsureSuccessStatusCode();
    }
}
