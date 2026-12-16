using System;
using System.Collections.Generic;

namespace SmashLab
{
    // Coordinates follow game/src/sim: X across the court, Y along it, Z up.
    public readonly struct CourtPoint
    {
        public readonly double X, Y, Z;

        public CourtPoint(double x, double y, double z) => (X, Y, Z) = (x, y, z);

        public static CourtPoint operator +(CourtPoint a, CourtPoint b) =>
            new CourtPoint(a.X + b.X, a.Y + b.Y, a.Z + b.Z);

        public static CourtPoint operator *(CourtPoint a, double s) =>
            new CourtPoint(a.X * s, a.Y * s, a.Z * s);

        public static CourtPoint Lerp(CourtPoint a, CourtPoint b, double t) =>
            new CourtPoint(a.X + (b.X - a.X) * t, a.Y + (b.Y - a.Y) * t, a.Z + (b.Z - a.Z) * t);
    }

    public sealed class ShuttleFlight
    {
        public const int TicksPerSecond = 120;
        public const double StepSeconds = 1.0 / TicksPerSecond;
        public const double PostX = 3.05;
        const double Gravity = 9.81;
        const double Drag = Gravity / (6.8 * 6.8);
        const int Substeps = 4;
        const double SubstepSeconds = StepSeconds / Substeps;

        // Output of the existing Shot Lab "smash" preset and solveAngleForSpeed.
        public static readonly CourtPoint SmashContact = new CourtPoint(0, 4.5, 2.7);
        public static readonly CourtPoint SmashVelocity =
            new CourtPoint(19.42441506688329, -80.34644414028996, -19.80255067714009);

        public CourtPoint Position { get; private set; }
        public CourtPoint Velocity { get; private set; }
        public double FlightTime { get; private set; }
        public double Apex { get; private set; }
        public double? NetClearance { get; private set; }
        public bool HitNet { get; private set; }
        public bool Landed { get; private set; }

        public ShuttleFlight(CourtPoint from, CourtPoint velocity)
        {
            Position = from;
            Velocity = velocity;
            Apex = from.Z;
        }

        public static double NetHeight(double x)
        {
            double t = Math.Min(Math.Abs(x) / PostX, 1);
            return 1.524 + (1.55 - 1.524) * t * t;
        }

        public void Step()
        {
            if (Landed) return;

            for (int i = 0; i < Substeps; i++)
            {
                CourtPoint before = Position;
                CourtPoint v = Velocity;
                double d = Drag * Math.Sqrt(v.X * v.X + v.Y * v.Y + v.Z * v.Z);
                Velocity = new CourtPoint(
                    v.X + -d * v.X * SubstepSeconds,
                    v.Y + -d * v.Y * SubstepSeconds,
                    v.Z + (-Gravity - d * v.Z) * SubstepSeconds);
                Position += Velocity * SubstepSeconds;
                FlightTime += SubstepSeconds;
                Apex = Math.Max(Apex, Position.Z);

                if (!HitNet && before.Y != 0 && Math.Sign(before.Y) != Math.Sign(Position.Y))
                {
                    CourtPoint crossing = CourtPoint.Lerp(before, Position, before.Y / (before.Y - Position.Y));
                    double clearance = crossing.Z - NetHeight(crossing.X);
                    NetClearance ??= clearance;
                    if (clearance < 0 && Math.Abs(crossing.X) <= PostX)
                    {
                        HitNet = true;
                        double side = Math.Sign(before.Y);
                        Position = new CourtPoint(crossing.X, side * 0.03, Math.Max(crossing.Z, 0.01));
                        Velocity = new CourtPoint(Velocity.X * 0.05, side * 0.4, Math.Min(Velocity.Z, 0) * 0.1);
                    }
                }

                if (Position.Z <= 0)
                {
                    double dz = before.Z - Position.Z;
                    CourtPoint floor = CourtPoint.Lerp(before, Position, before.Z / (dz == 0 ? 1 : dz));
                    Position = new CourtPoint(floor.X, floor.Y, 0);
                    Velocity = default;
                    Landed = true;
                    return;
                }
            }
        }

        public List<CourtPoint> Trace(int maxTicks)
        {
            var samples = new List<CourtPoint> { Position };
            for (int tick = 0; tick < maxTicks && !Landed; tick++)
            {
                Step();
                samples.Add(Position);
            }
            return samples;
        }
    }
}
