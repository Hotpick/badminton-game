using System;
using System.Text.Json;
using SmashLab;

foreach (string line in Console.In.ReadToEnd().Split('\n', StringSplitOptions.RemoveEmptyEntries))
{
    var input = JsonDocument.Parse(line).RootElement;
    bool usePreset = input.GetProperty("preset").GetBoolean();
    var from = usePreset ? ShuttleFlight.SmashContact : Point(input.GetProperty("from"));
    var velocity = usePreset ? ShuttleFlight.SmashVelocity : Point(input.GetProperty("velocity"));
    var flight = new ShuttleFlight(from, velocity);
    var samples = flight.Trace(120 * 12);
    Console.WriteLine(JsonSerializer.Serialize(new
    {
        from,
        velocity,
        samples,
        landing = flight.Landed ? (CourtPoint?)flight.Position : null,
        apexZ = flight.Apex,
        flightTime = flight.FlightTime,
        netClearance = flight.NetClearance,
        hitNet = flight.HitNet
    }, new JsonSerializerOptions { IncludeFields = true, PropertyNamingPolicy = JsonNamingPolicy.CamelCase }));
}

static CourtPoint Point(JsonElement point) => new CourtPoint(
    point.GetProperty("x").GetDouble(), point.GetProperty("y").GetDouble(), point.GetProperty("z").GetDouble());
