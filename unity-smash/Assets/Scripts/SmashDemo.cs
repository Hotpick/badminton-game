using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace SmashLab
{
    /// <summary>
    /// Smash drill: the opponent lifts, the shuttle falls into the fixed contact point, she smashes, and it repeats.
    /// The camera is the main game's (src/render/view.ts, cameraRig.ts): behind P1, 16 m from the net, 11 m up,
    /// pulling back when the shuttle would leave the top of the frame.
    /// </summary>
    public sealed class SmashDemo : MonoBehaviour
    {
        const int EndTick = 84;
        const float CorkRadius = .013f;
        const float CorkDepth = .012f;
        const float BindingRadius = .0135f;
        const float BindingEnd = .029f;
        const float FeatherRadius = .033f;
        const float FeatherEnd = .082f;
        /// <summary>The main game's lift preset aims its apex at 6 m.</summary>
        const double FeedApex = 6;
        const float PauseAfterLanding = 1.2f;
        /// <summary>Spread of the feed around the base contact, court metres: across (−x toward her backhand) and along.</summary>
        const double SpreadLeft = .40, SpreadRight = .25, SpreadAlong = .40;
        const double SinglesSideline = 2.59, BackLine = 6.7;

        // Main game camera, in court metres and internal 400 × 240 pixels.
        const float CameraY = 16, CameraZ = 11, LookY = -.5f, Focal = 380, OpticalY = 90, ViewHeight = 240;
        const float ZoomAnchorY = ViewHeight - 4, TopMargin = 10, MinZoom = .5f, LookAhead = .3f, ZoomOutRate = 6, ZoomInRate = 2.2f;
        static readonly float Pitch = Mathf.Atan2(CameraZ, CameraY - LookY);

        enum Phase { Ready, Windup, Feed, Smash, Landed }

        ShuttleFlight flight;
        List<CourtPoint> incoming, outgoing;
        int feedTicks;
        double feedApex, feedNetClearance;
        SmashAthlete athlete;
        SmashFeeder feeder;
        Camera view;
        Transform shuttle, landingMark;
        LineRenderer flightTrail;
        Vector3 contact, launchDirection, tumbleAxis;
        float clock, cycleStart, cycleEnd, feedTime, zoom = 1;
        int smashes;
        readonly System.Random random = new System.Random();
        CourtPoint smashContact = ShuttleFlight.SmashContact;
        float worstApproachClearance = float.PositiveInfinity;
        CourtPoint smashVelocity = ShuttleFlight.SmashVelocity, smashTarget;
        float contactGap, minimumApproachClearance, minimumDepartureClearance, maxFollowThroughGripAngle;
        GUIStyle panelStyle, titleStyle, noteStyle;

#if UNITY_WEBGL && !UNITY_EDITOR
        [System.Runtime.InteropServices.DllImport("__Internal")]
        static extern void PublishSmashDrill(float seconds, int phase, int smashes, float x, float y, float z,
            float contactGap, float approachClearance, float departureClearance, float followThroughGripAngle,
            float zoom, float feedApex, float feedSeconds, float feedNetClearance,
            float contactAcross, float contactAlong, float worstApproachClearance);
#endif

        void Awake()
        {
            Application.targetFrameRate = 60;
            QualitySettings.antiAliasing = 4;
            QualitySettings.shadows = ShadowQuality.All;
            QualitySettings.shadowDistance = 45;
            var scene = new SmashGeometry(transform);
            contact = World(ShuttleFlight.SmashContact);
            launchDirection = World(ShuttleFlight.SmashVelocity).normalized;
            tumbleAxis = Vector3.Cross(-launchDirection, Vector3.down).normalized;
            flight = new ShuttleFlight(ShuttleFlight.SmashContact, ShuttleFlight.SmashVelocity);
            outgoing = flight.Trace(ShuttleFlight.TicksPerSecond * 12);
            smashTarget = flight.Position;
            BuildCourt(scene);
            BuildLighting(scene);
            view.nearClipPlane = .3f;
            view.transform.position = World(new CourtPoint(0, CameraY, CameraZ));
            view.transform.LookAt(World(new CourtPoint(0, LookY, 0)));
            athlete = new SmashAthlete(scene, contact, launchDirection);
            feeder = new SmashFeeder(scene);
            incoming = SolveFeed(feeder.Contact, ShuttleFlight.SmashContact, 90, 300, out feedTicks, out feedApex, out feedNetClearance);
            Debug.Assert(feedTicks > 0 && feedNetClearance > 0, "No lift reaches the smash contact over the net.");
            BuildShuttle(scene);

            // Every corner of the spread must meet the strings cleanly, not only the feed that comes first.
            foreach (double across in new[] { -SpreadLeft, SpreadRight })
                foreach (double along in new[] { -SpreadAlong, SpreadAlong })
                {
                    // Not inside Debug.Assert: release builds strip the call together with its argument.
                    bool works = Aim(across, along);
                    Debug.Assert(works, $"Corner ({across}, {along}) of the spread does not work.");
                    worstApproachClearance = works ? Mathf.Min(worstApproachClearance, minimumApproachClearance) : -1;
                    ValidateFollowThrough();
                }
            NextFeed();
            Render(0);
        }

        /// <summary>A fresh contact point for the next feed, somewhere in the spread.</summary>
        void NextFeed()
        {
            for (int attempt = 0; attempt < 20; attempt++)
            {
                double across = -SpreadLeft + random.NextDouble() * (SpreadLeft + SpreadRight);
                double along = (random.NextDouble() * 2 - 1) * SpreadAlong;
                if (Aim(across, along)) break;
            }
            Debug.Assert(minimumApproachClearance > 0, "No feed in the spread works.");

            // Seconds from the smash contact: the feeder winds up, lifts, she smashes, the shuttle lands, a pause.
            feedTime = -(float)feedTicks / ShuttleFlight.TicksPerSecond;
            float landed = (outgoing.Count - 1f) / ShuttleFlight.TicksPerSecond;
            cycleStart = feedTime - feeder.SecondsBeforeContact;
            cycleEnd = Mathf.Max(landed + PauseAfterLanding, SmashAthlete.ReturnEnd, feedTime + feeder.SecondsAfterContact);
            clock = cycleStart;
        }

        /// <summary>
        /// Moves the contact by (across, along) metres from the base one, re-solves the lift and the smash
        /// and checks the strike. False when the smash would not land in, or the shuttle would cross the strings.
        /// </summary>
        bool Aim(double across, double along)
        {
            smashContact = ShuttleFlight.SmashContact + new CourtPoint(across, along, 0);
            // Same speed, aimed at the same spot: from deeper she hits flatter, from closer steeper.
            smashVelocity = SolveSmash(smashContact, smashTarget, ShuttleFlight.SmashVelocity);
            flight = new ShuttleFlight(smashContact, smashVelocity);
            outgoing = flight.Trace(ShuttleFlight.TicksPerSecond * 12);
            if (flight.HitNet || System.Math.Abs(flight.Position.X) > SinglesSideline || flight.Position.Y < -BackLine) return false;
            launchDirection = World(smashVelocity).normalized;
            tumbleAxis = Vector3.Cross(-launchDirection, Vector3.down).normalized;
            athlete.Aim(launchDirection);
            var feed = SolveFeed(feeder.Contact, smashContact, feedTicks - 30, feedTicks + 30,
                out int ticks, out double apex, out double netClearance);
            if (ticks == 0) return false;
            (incoming, feedTicks, feedApex, feedNetClearance) = (feed, ticks, apex, netClearance);
            contact = World(smashContact);
            athlete.Shift = contact - World(ShuttleFlight.SmashContact);
            landingMark.position = World(flight.Position) + Vector3.up * .01f;
            ValidateContact();
            return contactGap < .00005f && minimumApproachClearance > 0 && minimumDepartureClearance > 0;
        }

        /// <summary>
        /// A lift from the feeder's racket that reaches the smash contact exactly on a whole tick, falling.
        /// Of the flight times that can, the one whose apex is nearest the main game's 6 m.
        /// </summary>
        static List<CourtPoint> SolveFeed(CourtPoint from, CourtPoint to, int fewestTicks, int mostTicks,
            out int ticks, out double apex, out double netClearance)
        {
            double dx = to.X - from.X, dy = to.Y - from.Y;
            double distance = System.Math.Sqrt(dx * dx + dy * dy);
            var aim = new CourtPoint(dx / distance, dy / distance, 0);
            ticks = 0;
            apex = netClearance = double.NaN;
            double bestAlong = 0, bestUp = 0;
            for (int n = System.Math.Max(30, fewestTicks); n <= mostTicks; n++)
            {
                // Newton's method on (horizontal speed, vertical speed) for the position after n ticks.
                double along = distance / (n * ShuttleFlight.StepSeconds) * 1.6, up = 12;
                bool solved = false;
                for (int iteration = 0; iteration < 40 && !solved; iteration++)
                {
                    FeedError(from, aim, distance, to.Z, n, along, up, out double ea, out double ez);
                    if (System.Math.Abs(ea) + System.Math.Abs(ez) < 1e-9) { solved = true; break; }
                    const double h = 1e-6;
                    FeedError(from, aim, distance, to.Z, n, along + h, up, out double aa, out double za);
                    FeedError(from, aim, distance, to.Z, n, along, up + h, out double ab, out double zb);
                    double j11 = (aa - ea) / h, j21 = (za - ez) / h, j12 = (ab - ea) / h, j22 = (zb - ez) / h;
                    double det = j11 * j22 - j12 * j21;
                    if (System.Math.Abs(det) < 1e-12) break;
                    along -= (j22 * ea - j12 * ez) / det;
                    up -= (j11 * ez - j21 * ea) / det;
                    if (along <= 0 || up <= 0 || along > 80 || up > 80) break;
                }
                if (!solved) continue;
                ShuttleFlight shot = FeedError(from, aim, distance, to.Z, n, along, up, out _, out _);
                if (shot.HitNet || shot.Landed || shot.Velocity.Z >= 0) continue;
                if (ticks > 0 && System.Math.Abs(shot.Apex - FeedApex) >= System.Math.Abs(apex - FeedApex)) continue;
                ticks = n;
                apex = shot.Apex;
                netClearance = shot.NetClearance ?? double.NaN;
                bestAlong = along;
                bestUp = up;
            }
            if (ticks == 0) return null;
            var trace = new ShuttleFlight(from, new CourtPoint(aim.X * bestAlong, aim.Y * bestAlong, bestUp)).Trace(ticks);
            trace[ticks] = to;
            return trace;
        }

        /// <summary>A launch at the given speed from <paramref name="from"/> that lands on <paramref name="target"/>, the flatter of the two.</summary>
        static CourtPoint SolveSmash(CourtPoint from, CourtPoint target, CourtPoint like)
        {
            double speed = System.Math.Sqrt(like.X * like.X + like.Y * like.Y + like.Z * like.Z);
            double dx = target.X - from.X, dy = target.Y - from.Y;
            double distance = System.Math.Sqrt(dx * dx + dy * dy);
            double lo = -1.2, hi = .3;
            CourtPoint velocity = like;
            for (int i = 0; i < 60; i++)
            {
                double angle = (lo + hi) / 2;
                velocity = new CourtPoint(dx / distance * speed * System.Math.Cos(angle),
                    dy / distance * speed * System.Math.Cos(angle), speed * System.Math.Sin(angle));
                var shot = new ShuttleFlight(from, velocity);
                while (!shot.Landed) shot.Step();
                double reach = (shot.Position.X - from.X) * dx / distance + (shot.Position.Y - from.Y) * dy / distance;
                if (reach < distance) lo = angle; else hi = angle;
            }
            return velocity;
        }

        static ShuttleFlight FeedError(CourtPoint from, CourtPoint aim, double distance, double height, int ticks,
            double along, double up, out double alongError, out double heightError)
        {
            var shot = new ShuttleFlight(from, new CourtPoint(aim.X * along, aim.Y * along, up));
            for (int i = 0; i < ticks; i++) shot.Step();
            double px = shot.Position.X - from.X, py = shot.Position.Y - from.Y;
            alongError = px * aim.X + py * aim.Y - distance;
            heightError = shot.Position.Z - height;
            return shot;
        }

        void Update()
        {
            float dt = Mathf.Min(Time.unscaledDeltaTime, .1f);
            float previous = clock;
            clock += dt;
            if (previous < 0 && clock >= 0) smashes++;
            if (clock > cycleEnd) NextFeed();
            Render(dt);
        }

        void ValidateContact()
        {
            athlete.Sample(0);
            contactGap = Vector3.Distance(athlete.StringSurface, contact);
            Debug.Assert(contactGap < .00005f, $"Cork misses the string surface by {contactGap:F6} m.");

            // Check the cork, binding and feather envelope at eight samples per tick
            // on both sides of impact. The frozen contact pose alone can hide a pass-through.
            minimumApproachClearance = minimumDepartureClearance = float.PositiveInfinity;
            const int sampleCount = 48;
            for (int i = -3 * sampleCount; i <= sampleCount; i++)
            {
                if (i == 0) continue;
                float relativeTick = i / 8f;
                athlete.Sample(relativeTick / ShuttleFlight.TicksPerSecond);
                SampleShuttle(relativeTick, out Vector3 tip, out Vector3 axis);
                // Earlier in the swing the infinite plane can extend far beyond the hoop.
                if (i < -sampleCount && (tip - athlete.StringSurface).sqrMagnitude > .24f * .24f) continue;
                float clearance = ShuttleClearance(tip, axis);
                if (i < 0) minimumApproachClearance = Mathf.Min(minimumApproachClearance, clearance);
                else minimumDepartureClearance = Mathf.Min(minimumDepartureClearance, clearance);
            }

            Debug.Assert(minimumApproachClearance > 0 && minimumDepartureClearance > 0,
                $"Shuttle crosses the string plane near impact: {minimumApproachClearance:F6} m before, " +
                $"{minimumDepartureClearance:F6} m after.");
        }

        void ValidateFollowThrough()
        {
            // Sample the follow-through and recovery between display frames as well.
            for (int i = 0; i <= EndTick * 4; i++)
            {
                athlete.Sample(i / (4f * ShuttleFlight.TicksPerSecond));
                maxFollowThroughGripAngle = Mathf.Max(maxFollowThroughGripAngle, athlete.ForearmToShaftAngle);
            }
            // This range describes the grip used by this animation.
            Debug.Assert(maxFollowThroughGripAngle < 35,
                $"Racket separates from the forearm during the follow-through: {maxFollowThroughGripAngle:F1} degrees.");
        }

        float ShuttleClearance(Vector3 tip, Vector3 axis)
        {
            float axial = Vector3.Dot(axis, athlete.StrikeNormal);
            float radial = Mathf.Sqrt(Mathf.Max(0, 1 - axial * axial));
            float tipClearance = Vector3.Dot(tip - athlete.StringSurface, athlete.StrikeNormal);
            float cork = -CorkDepth * axial - Mathf.Sqrt(
                Mathf.Pow(CorkDepth * axial, 2) + Mathf.Pow(CorkRadius * radial, 2));
            float binding = Mathf.Min(-.022f * axial, -BindingEnd * axial) - BindingRadius * radial;
            float feathers = Mathf.Min(-.022f * axial - .012f * radial, -FeatherEnd * axial - FeatherRadius * radial);
            return tipClearance + Mathf.Min(cork, binding, feathers);
        }

        /// <summary>Cork tip and axis (towards the cork) at a tick relative to the smash contact.</summary>
        void SampleShuttle(float relativeTick, out Vector3 tip, out Vector3 axis)
        {
            if (relativeTick < 0)
            {
                float at = Mathf.Max(0, feedTicks + relativeTick);
                tip = World(Sample(incoming, at));
                // Cork first in flight; it squares up to the strings over the last few ticks.
                int index = Mathf.Min(Mathf.FloorToInt(at), incoming.Count - 2);
                Vector3 heading = (World(incoming[index + 1]) - World(incoming[index])).normalized;
                float turn = Mathf.SmoothStep(0, 1, Mathf.InverseLerp(-7, 0, relativeTick));
                axis = Vector3.Slerp(heading, -launchDirection, turn);
                return;
            }

            tip = World(Sample(outgoing, relativeTick));
            int outIndex = Mathf.Min(Mathf.FloorToInt(relativeTick), outgoing.Count - 2);
            Vector3 outHeading = (World(outgoing[outIndex + 1]) - World(outgoing[outIndex])).normalized;
            // The cork faces the strings on impact. The shuttle tumbles once clear of the face.
            float tumble = Mathf.SmoothStep(0, 1, Mathf.InverseLerp(0, 5, relativeTick));
            axis = Vector3.Slerp(Quaternion.AngleAxis(180 * tumble, tumbleAxis) * -launchDirection,
                outHeading, tumble * tumble);
        }

        Phase CurrentPhase =>
            clock < feedTime - .55f ? Phase.Ready
            : clock < feedTime ? Phase.Windup
            : clock < 0 ? Phase.Feed
            : clock * ShuttleFlight.TicksPerSecond < outgoing.Count - 1 ? Phase.Smash
            : Phase.Landed;

        void Render(float dt)
        {
            float relativeTick = clock * ShuttleFlight.TicksPerSecond;
            athlete.Sample(clock);
            feeder.Sample(clock - feedTime);

            Phase phase = CurrentPhase;
            bool inFlight = phase == Phase.Feed || phase == Phase.Smash;
            bool landed = phase == Phase.Landed;
            shuttle.gameObject.SetActive(inFlight || landed);
            SampleShuttle(relativeTick, out Vector3 position, out Vector3 axis);
            shuttle.SetPositionAndRotation(position, Quaternion.LookRotation(axis, tumbleAxis));
            landingMark.gameObject.SetActive(landed);
            const float traceStart = 2.5f;
            flightTrail.enabled = phase == Phase.Smash && relativeTick > traceStart;
            if (flightTrail.enabled)
            {
                for (int i = 0; i < flightTrail.positionCount; i++)
                {
                    float age = (flightTrail.positionCount - 1 - i) * .65f;
                    flightTrail.SetPosition(i, World(Sample(outgoing, Mathf.Max(traceStart, relativeTick - age))));
                }
            }

            UpdateCamera(inFlight ? position : (Vector3?)null, dt);
#if UNITY_WEBGL && !UNITY_EDITOR
            PublishSmashDrill(clock, (int)phase, smashes, position.x, position.y, position.z, contactGap,
                minimumApproachClearance, minimumDepartureClearance, maxFollowThroughGripAngle,
                zoom, (float)feedApex, feedTicks / (float)ShuttleFlight.TicksPerSecond, (float)feedNetClearance,
                (float)(smashContact.X - ShuttleFlight.SmashContact.X), (float)(smashContact.Y - ShuttleFlight.SmashContact.Y),
                worstApproachClearance);
#endif
        }

        /// <summary>The main game's CameraRig: zoom out until the shuttle, 0.3 s ahead too, clears the top margin.</summary>
        void UpdateCamera(Vector3? shuttlePosition, float dt)
        {
            float want = 1;
            if (shuttlePosition is Vector3 p)
            {
                float ahead = clock + LookAhead;
                Vector3 later = ahead < 0
                    ? World(Sample(incoming, Mathf.Clamp(feedTicks + ahead * ShuttleFlight.TicksPerSecond, 0, feedTicks)))
                    : World(Sample(outgoing, ahead * ShuttleFlight.TicksPerSecond));
                foreach (Vector3 point in new[] { p, later })
                {
                    float top = ScreenY(point);
                    if (top < TopMargin) want = Mathf.Min(want, (ZoomAnchorY - TopMargin) / (ZoomAnchorY - top));
                }
                want = Mathf.Max(MinZoom, want);
            }
            float rate = want < zoom ? ZoomOutRate : ZoomInRate;
            zoom += (want - zoom) * (1 - Mathf.Exp(-rate * dt));
            if (dt == 0) zoom = want;
            if (Mathf.Abs(zoom - 1) < 1e-3f && want == 1) zoom = 1;

            // Scaling the picture about the bottom anchor is an off-centre frustum around the optical axis.
            float near = view.nearClipPlane, far = view.farClipPlane;
            float topPixel = ZoomAnchorY - ZoomAnchorY / zoom;
            float bottomPixel = ZoomAnchorY + (ViewHeight - ZoomAnchorY) / zoom;
            float halfWidth = ViewHeight * view.aspect * .5f / zoom;
            view.projectionMatrix = OffCenter(-near * halfWidth / Focal, near * halfWidth / Focal,
                near * (OpticalY - bottomPixel) / Focal, near * (OpticalY - topPixel) / Focal, near, far);
        }

        /// <summary>view.ts toScreen(): the internal-pixel row of a Unity point.</summary>
        static float ScreenY(Vector3 point)
        {
            float ry = -point.z - CameraY, rz = point.y - CameraZ;
            float depth = Mathf.Max(.1f, -ry * Mathf.Cos(Pitch) - rz * Mathf.Sin(Pitch));
            float up = -ry * Mathf.Sin(Pitch) + rz * Mathf.Cos(Pitch);
            return OpticalY - Focal * up / depth;
        }

        static Matrix4x4 OffCenter(float left, float right, float bottom, float top, float near, float far)
        {
            var m = new Matrix4x4();
            m[0, 0] = 2 * near / (right - left);
            m[0, 2] = (right + left) / (right - left);
            m[1, 1] = 2 * near / (top - bottom);
            m[1, 2] = (top + bottom) / (top - bottom);
            m[2, 2] = -(far + near) / (far - near);
            m[2, 3] = -2 * far * near / (far - near);
            m[3, 2] = -1;
            return m;
        }

        static CourtPoint Sample(IReadOnlyList<CourtPoint> samples, float at)
        {
            int index = Mathf.FloorToInt(at);
            return index >= samples.Count - 1
                ? samples[samples.Count - 1]
                : CourtPoint.Lerp(samples[index], samples[index + 1], at - index);
        }

        static Vector3 World(CourtPoint point) => new Vector3((float)point.X, (float)point.Z, (float)-point.Y);

        void BuildShuttle(SmashGeometry scene)
        {
            shuttle = scene.Group("Shuttle / cork tip");
            var ivory = scene.Color(0xFFF9E6);
            var feathers = scene.Color(0xDFE8E8);
            var ribbon = scene.Color(0x233440);
            scene.Ball("Cork dome", new Vector3(0, 0, -CorkDepth), new Vector3(2 * CorkRadius, 2 * CorkRadius, 2 * CorkDepth), ivory, shuttle);
            scene.Rod("Binding", new Vector3(0, 0, -.022f), new Vector3(0, 0, -BindingEnd), 2 * BindingRadius, ribbon, shuttle);
            scene.Skirt(feathers, shuttle);
            flightTrail = scene.Group("Shuttle flight trace").gameObject.AddComponent<LineRenderer>();
            flightTrail.sharedMaterial = scene.Color(0xB2CFBF);
            flightTrail.positionCount = 5;
            flightTrail.startWidth = .003f;
            flightTrail.endWidth = .024f;
            flightTrail.shadowCastingMode = ShadowCastingMode.Off;
            flightTrail.receiveShadows = false;
            for (int i = 0; i < 16; i++)
            {
                float a = i * 2 * Mathf.PI / 16;
                Vector3 spoke = new Vector3(Mathf.Cos(a), Mathf.Sin(a), 0);
                scene.Rod("Quill", Vector3.back * .025f + spoke * .011f,
                    Vector3.back * FeatherEnd + spoke * FeatherRadius, .0014f, ivory, shuttle);
            }
        }

        void BuildLighting(SmashGeometry scene)
        {
            view = scene.Group("Main game camera").gameObject.AddComponent<Camera>();
            view.clearFlags = CameraClearFlags.SolidColor;
            view.backgroundColor = new Color32(21, 38, 49, 255);
            RenderSettings.ambientMode = AmbientMode.Flat;
            RenderSettings.ambientLight = new Color(.53f, .58f, .66f);

            Light key = scene.Group("Overhead court light").gameObject.AddComponent<Light>();
            key.type = LightType.Directional;
            key.transform.rotation = Quaternion.Euler(55, -34, 0);
            key.intensity = 1.08f;
            key.color = new Color(1f, .92f, .80f);
            key.shadows = LightShadows.Soft;

            Light rim = scene.Group("Cool fill").gameObject.AddComponent<Light>();
            rim.type = LightType.Directional;
            rim.transform.rotation = Quaternion.Euler(24, 132, 0);
            rim.intensity = .32f;
            rim.color = new Color(.67f, .83f, 1f);
        }

        void BuildCourt(SmashGeometry scene)
        {
            var apron = scene.Color(0x192D34);
            var blue = scene.Color(0x17616A);
            var service = scene.Color(0x1B6871);
            var line = scene.Color(0xC9E6DF);
            var mesh = scene.Color(0x819FA3);
            var frame = scene.Color(0xBDCDD0);

            scene.Box("Floor", new Vector3(0, -.14f, 0), new Vector3(26, .24f, 29), apron);
            scene.Box("Mat", new Vector3(0, -.02f, 0), new Vector3(6.72f, .04f, 14.02f), blue);
            scene.Box("Service area", new Vector3(0, -.012f, 0), new Vector3(5.18f, .024f, 3.96f), service);
            foreach (float x in new[] { -3.05f, -2.59f, 2.59f, 3.05f })
                scene.Box("Sideline", new Vector3(x, .002f, 0), new Vector3(.04f, .004f, 13.44f), line);
            foreach (float z in new[] { -6.7f, -5.94f, -1.98f, 1.98f, 5.94f, 6.7f })
                scene.Box("Crosscourt line", new Vector3(0, .002f, z), new Vector3(6.14f, .004f, .04f), line);
            foreach (float z in new[] { -4.34f, 4.34f })
                scene.Box("Service centerline", new Vector3(0, .002f, z), new Vector3(.04f, .004f, 4.72f), line);

            const int bays = 48;
            const float bottom = .77f;
            float post = (float)ShuttleFlight.PostX;
            foreach (float x in new[] { -post, post })
            {
                scene.Rod("Net post", new Vector3(x, 0, 0), new Vector3(x, 1.55f, 0), .052f, frame);
                scene.Box("Post foot", new Vector3(x, .032f, 0), new Vector3(.28f, .064f, .37f), apron);
            }
            for (int i = 0; i <= bays; i++)
            {
                float x = Mathf.Lerp(-post, post, (float)i / bays);
                float y = (float)ShuttleFlight.NetHeight(x);
                scene.Rod("Net vertical", new Vector3(x, bottom, 0), new Vector3(x, y, 0), .005f, mesh);
                if (i == bays) continue;
                float next = Mathf.Lerp(-post, post, (i + 1f) / bays);
                scene.Rod("Net tape", new Vector3(x, y - .008f, 0),
                    new Vector3(next, (float)ShuttleFlight.NetHeight(next) - .008f, 0), .016f, line);
            }
            for (int i = 0; i < 9; i++)
            {
                float y = bottom + i * .091f;
                scene.Rod("Net horizontal", new Vector3(-post, y, 0), new Vector3(post, y, 0), .005f, mesh);
            }
            landingMark = scene.Ball("Landing marker", World(flight.Position) + Vector3.up * .01f,
                new Vector3(.19f, .015f, .19f), scene.Color(0xF5AF44));
            landingMark.gameObject.SetActive(false);
        }

        void OnGUI()
        {
            if (view == null) return;
            if (panelStyle == null)
            {
                panelStyle = new GUIStyle(GUI.skin.box);
                titleStyle = new GUIStyle(GUI.skin.label) { fontSize = 19, fontStyle = FontStyle.Bold };
                noteStyle = new GUIStyle(GUI.skin.label) { fontSize = 14 };
            }

            float scale = Mathf.Min(Screen.width / 760f, Screen.height / 410f, 1.5f);
            var oldMatrix = GUI.matrix;
            GUI.matrix = Matrix4x4.Scale(new Vector3(scale, scale, 1));
            float speed = (float)System.Math.Sqrt(ShuttleFlight.SmashVelocity.X * ShuttleFlight.SmashVelocity.X
                + ShuttleFlight.SmashVelocity.Y * ShuttleFlight.SmashVelocity.Y
                + ShuttleFlight.SmashVelocity.Z * ShuttleFlight.SmashVelocity.Z) * 3.6f;
            GUI.Box(new Rect(12, 12, 214, 64), GUIContent.none, panelStyle);
            GUI.Label(new Rect(22, 14, 200, 27), $"Smashes: {smashes}", titleStyle);
            GUI.Label(new Rect(22, 44, 200, 24), smashes > 0 ? $"Last smash {speed:F0} km/h" : "Waiting for the lift", noteStyle);
            GUI.matrix = oldMatrix;
        }
    }
}
