using System.Data.Common;
using System.Text.Json;
using Microsoft.Data.Sqlite;
using Npgsql;

public record Change(int Id, bool? Closed, string? Owner, bool Deleted = false);
public record Event(int Id, string Action, string Role, long At);
public record Board(int Revision, List<Change> Changes, List<Ticket> Added, List<Event> History)
{
    public static Board Empty => new(0, [], [], []);
    public IEnumerable<Ticket> Apply(IEnumerable<Ticket> seed)
    {
        foreach (var ticket in Added.Concat(seed))
        {
            var delta = Changes.Find(c => c.Id == ticket.Id);
            if (delta?.Deleted == true) continue;
            yield return ticket with { Closed = delta?.Closed ?? ticket.Closed, Owner = delta?.Owner ?? ticket.Owner };
        }
    }
}
public record Ticket(int Id, string Name, string Subject, string Message, string Reply, int Rating, int Day, string Time, string Channel, bool Closed, int Seconds, string Owner = "");
public record Edit(int Revision, bool? Closed = null, string? Owner = null, string? Subject = null, string? Message = null);
public record Credentials(string Username, string Password);

public sealed class Store(string? connection)
{
    DbConnection Open()
    {
        DbConnection db = string.IsNullOrEmpty(connection) ? new SqliteConnection("Data Source=desk.db") : new NpgsqlConnection(connection);
        db.Open();
        return db;
    }
    static DbCommand Query(DbConnection db, string sql, params object[] args)
    {
        var cmd = db.CreateCommand();
        cmd.CommandText = sql;
        for (int i = 0; i < args.Length; i++)
        {
            var p = cmd.CreateParameter();
            p.ParameterName = "p" + i;
            p.Value = args[i];
            cmd.Parameters.Add(p);
        }
        return cmd;
    }
    public void Init()
    {
        using var db = Open();
        using var cmd = Query(db, """
        CREATE TABLE IF NOT EXISTS accounts (username TEXT PRIMARY KEY, hash TEXT NOT NULL, role TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS boards (id INTEGER PRIMARY KEY, revision INTEGER NOT NULL, payload TEXT NOT NULL);
        INSERT INTO boards VALUES (1,0,@p0) ON CONFLICT DO NOTHING;
        """, JsonSerializer.Serialize(Board.Empty));
        cmd.ExecuteNonQuery();
    }
    public bool Register(string user, string hash, string role)
    {
        using var db = Open();
        using var cmd = Query(db, "INSERT INTO accounts VALUES (@p0,@p1,@p2) ON CONFLICT DO NOTHING", user, hash, role);
        return cmd.ExecuteNonQuery() == 1;
    }
    public (string hash, string role)? Find(string user)
    {
        using var db = Open();
        using var cmd = Query(db, "SELECT hash,role FROM accounts WHERE username=@p0", user);
        using var r = cmd.ExecuteReader();
        return r.Read() ? (r.GetString(0), r.GetString(1)) : null;
    }
    public Board Load()
    {
        using var db = Open();
        using var cmd = Query(db, "SELECT payload FROM boards WHERE id=1");
        return JsonSerializer.Deserialize<Board>((string)cmd.ExecuteScalar()!)!;
    }
    public bool Save(Board b, int previous)
    {
        using var db = Open();
        using var cmd = Query(db, "UPDATE boards SET revision=@p0,payload=@p1 WHERE id=1 AND revision=@p2", b.Revision, JsonSerializer.Serialize(b), previous);
        return cmd.ExecuteNonQuery() == 1;
    }
}
