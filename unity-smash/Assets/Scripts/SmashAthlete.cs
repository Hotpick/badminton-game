using UnityEngine;

namespace SmashLab
{
    internal sealed class SmashAthlete
    {
        const float GripToStrings = 0.53f;
        const float StringDiameter = .0015f;
        const uint Skin = 0xF2C4A4;
        /// <summary>Seconds after contact when she walks back to the ready stance; from ReturnEnd on, the pose equals the one before the swing.</summary>
        public const float ReturnStart = .75f, ReturnEnd = 1.35f;
        readonly Vector3 baseContact;
        Vector3 launchDirection, gripFromContact;
        /// <summary>Where this swing's contact sits, as of the current sample.</summary>
        Vector3 contact;
        /// <summary>Approach window before the swing; she reads the lift and steps under it.</summary>
        const float MoveStart = -1.25f, MoveEnd = -.70f;

        /// <summary>Horizontal offset of this feed's contact from the base contact. She steps there and back.</summary>
        public Vector3 Shift { get; set; }
        Quaternion contactRotation, gripInForearm;
        static readonly Vector3 OverheadElbowPole = new Vector3(.88f, -.7f, -.18f);
        static readonly Vector3 FinishElbowPole = new Vector3(.9f, .35f, -.7f);
        readonly Transform torso, head, pelvis, racket;
        readonly Transform[] upperArms = new Transform[2], forearms = new Transform[2], hands = new Transform[2];
        readonly Transform[] thighs = new Transform[2], shins = new Transform[2], socks = new Transform[2], shoes = new Transform[2];
        readonly Transform[] sleeves = new Transform[2], shorts = new Transform[2];

        public Vector3 StrikeNormal => racket.forward;
        public float ForearmToShaftAngle => Vector3.Angle(forearms[1].up, racket.up);
        public Vector3 StringSurface => racket.position + StrikeNormal * (StringDiameter * .5f);

        public SmashAthlete(SmashGeometry scene, Vector3 contact, Vector3 launchDirection)
        {
            baseContact = this.contact = contact;

            var athlete = scene.Group("Right-handed athlete");
            Material skin = scene.Color(Skin);
            Material jersey = JerseyPrint(scene);
            Material sky = scene.Color(0xA9D4E0);
            Material coral = scene.Color(0xE0959A);
            Material navy = scene.Color(0x4A5C82);
            Material shortsFabric = scene.Color(0x34405C);
            Material sockKnit = scene.Color(0xF4F2EE);
            Material mint = scene.Color(0x5FA892);
            Material shoeUpper = scene.Color(0xEDEDEF);
            Material sole = scene.Color(0x5E636D);

            // Pixel-art athlete: blocky limbs, printed jersey and a voxel bob.
            pelvis = scene.Box("Shorts / hips", new Vector3(0, -.03f, 0), new Vector3(.33f, .20f, .22f), shortsFabric, athlete);
            scene.Box("Waistband", new Vector3(0, .43f, 0), new Vector3(1.02f, .12f, 1.02f), navy, pelvis);
            torso = scene.Group("Jersey", athlete);
            scene.Box("Jersey body", new Vector3(0, .265f, .005f), new Vector3(.34f, .47f, .20f), jersey, torso);
            scene.Box("Shoulder yoke", new Vector3(0, .487f, .005f), new Vector3(.346f, .03f, .206f), sky, torso);
            scene.Box("Collar", new Vector3(0, .51f, -.005f), new Vector3(.15f, .03f, .13f), navy, torso);
            scene.Box("Placket", new Vector3(0, .455f, .107f), new Vector3(.032f, .07f, .006f), navy, torso);
            scene.Box("Neck", new Vector3(0, .55f, .0f), new Vector3(.085f, .10f, .085f), skin, torso);
            scene.Decal("Jersey badge", new Vector3(.075f, .385f, .1055f), new Vector2(.05f, .03f), Badge(scene), torso);
            for (int i = 0; i < 2; i++)
            {
                float side = i == 0 ? -1 : 1;
                scene.Box("Side panel", new Vector3(side * .168f, .22f, .005f), new Vector3(.014f, .36f, .204f), coral, torso);
                Transform flap = scene.Box("Collar point", new Vector3(side * .036f, .49f, .104f), new Vector3(.06f, .035f, .012f), navy, torso);
                flap.localRotation = Quaternion.Euler(0, 0, side * 28);
                scene.Box("Shorts panel", new Vector3(side * .5f, -.1f, 0), new Vector3(.04f, .8f, .6f), coral, pelvis);
            }

            head = scene.Group("Head", athlete);
            scene.Box("Head", new Vector3(0, .02f, 0), new Vector3(.20f, .22f, .20f), skin, head);
            scene.Decal("Face", new Vector3(0, -.015f, .1005f), new Vector2(.18f, .14f), Face(scene, Skin), head);
            MakeHair(scene, head, -.06f, 0x2E2226, 0x3E2E31);

            for (int i = 0; i < 2; i++)
            {
                float side = i == 0 ? -1 : 1;
                sleeves[i] = scene.Box("Sleeve", Vector3.zero, Vector3.one, sky, athlete);
                scene.Box("Sleeve print", new Vector3(0, -.05f, 0), new Vector3(1.02f, .3f, 1.02f), coral, sleeves[i]);
                scene.Box("Sleeve cuff", new Vector3(0, .41f, 0), new Vector3(1.06f, .16f, 1.06f), navy, sleeves[i]);
                upperArms[i] = scene.Box("Upper arm", Vector3.zero, Vector3.one, skin, athlete);
                forearms[i] = scene.Box("Forearm", Vector3.zero, Vector3.one, skin, athlete);
                scene.Box("Wristband", new Vector3(0, .33f, 0), new Vector3(1.18f, .16f, 1.18f), navy, forearms[i]);
                scene.Box("Wristband stripe", new Vector3(0, .33f, 0), new Vector3(1.2f, .05f, 1.2f), coral, forearms[i]);
                hands[i] = scene.Box("Hand", Vector3.zero, new Vector3(.072f, .095f, .05f), skin, athlete);
                thighs[i] = scene.Box("Thigh", Vector3.zero, Vector3.one, skin, athlete);
                shorts[i] = scene.Box("Shorts / leg", Vector3.zero, Vector3.one, shortsFabric, athlete);
                scene.Box("Shorts stripe", new Vector3(side * .5f, .05f, 0), new Vector3(.08f, .7f, .5f), coral, shorts[i]);
                shins[i] = scene.Box("Shin", Vector3.zero, Vector3.one, skin, athlete);
                socks[i] = scene.Box("Knee sock", Vector3.zero, Vector3.one, sockKnit, athlete);
                scene.Box("Sock stripe", new Vector3(0, -.33f, 0), new Vector3(1.04f, .045f, 1.04f), mint, socks[i]);
                scene.Box("Sock stripe", new Vector3(0, -.25f, 0), new Vector3(1.04f, .045f, 1.04f), coral, socks[i]);
                shoes[i] = scene.Group("Court shoe", athlete);
                scene.Box("Shoe upper", new Vector3(0, -.04f, .055f), new Vector3(.125f, .10f, .245f), shoeUpper, shoes[i]);
                scene.Box("Outsole", new Vector3(0, -.0895f, .058f), new Vector3(.135f, .035f, .26f), sole, shoes[i]);
                scene.Box("Toe cap", new Vector3(0, -.055f, .165f), new Vector3(.128f, .05f, .03f), sole, shoes[i]);
                scene.Box("Heel tab", new Vector3(0, -.02f, -.065f), new Vector3(.128f, .06f, .03f), navy, shoes[i]);
                for (int s = 0; s < 3; s++)
                {
                    scene.Box("Lace", new Vector3(0, .012f, .07f + s * .03f), new Vector3(.07f, .008f, .012f), sole, shoes[i]);
                    scene.Box("Side stripe", new Vector3(0, -.065f + s * .018f, .045f), new Vector3(.129f, .007f, .12f),
                        s == 1 ? coral : navy, shoes[i]);
                }
            }

            racket = scene.Group("Racket / string plane");
            MakeRacket(scene, racket, scene.Color(0xF5AF44), scene.Color(0xD6E4DF), sole);

            Aim(launchDirection);
        }

        /// <summary>Points the string face along the smash. The racket is gripped the same way for every aim.</summary>
        public void Aim(Vector3 direction)
        {
            launchDirection = direction;
            Vector3 faceUp = Vector3.ProjectOnPlane(new Vector3(0.13f, 1, 0), direction).normalized;
            contactRotation = Quaternion.LookRotation(direction, faceUp);
            gripFromContact = -direction * (StringDiameter * .5f) - faceUp * GripToStrings;
            Sample(0);
            gripInForearm = Quaternion.Inverse(forearms[1].rotation) * contactRotation;
        }

        public void Sample(float secondsFromContact)
        {
            float t = secondsFromContact;
            contact = baseContact + Shift * (Ease(MoveStart, MoveEnd, t) - Ease(ReturnStart, ReturnEnd, t));
            float coil = Ease(-.57f, -.16f, t) - Ease(-.16f, .025f, t);
            float unwind = Ease(-.13f, .16f, t) - Ease(.28f, .63f, t);
            float air = Ease(-.17f, -.015f, t) * (1 - Ease(.025f, .23f, t));
            // After the follow-through she steps back into the ready stance for the next feed.
            float step = Ease(-.09f, .23f, t) - Ease(ReturnStart, ReturnEnd, t);
            Vector3 hips = contact + new Vector3(-.25f - .055f * unwind, 0, -.42f + .27f * step);
            hips.y = .87f - .09f * coil + .30f * air - .085f * (Ease(.16f, .24f, t) - Ease(.24f, .49f, t));

            Quaternion hipRotation = Quaternion.Euler(0, 20 * coil - 23 * unwind, 0);
            Quaternion chestRotation = Quaternion.Euler(7 + 11 * unwind, 44 * coil - 39 * unwind, -7 * coil + 11 * unwind);
            pelvis.SetPositionAndRotation(hips, hipRotation);
            torso.SetPositionAndRotation(hips, chestRotation);
            head.SetPositionAndRotation(torso.TransformPoint(new Vector3(0, .619f, .028f)),
                Quaternion.Euler(-33 * (Ease(-.6f, -.24f, t) - Ease(.02f, .22f, t)), 9 - 21 * unwind, 0));

            Vector3 shoulder = torso.TransformPoint(new Vector3(.205f, .407f, .04f));
            Vector3 grip = StrikeGrip(t);
            float across = Ease(.012f, .14f, t) - Ease(.24f, .60f, t);
            Vector3 pole = Vector3.Lerp(OverheadElbowPole, FinishElbowPole, across);
            Vector3 elbow = PoseArm(1, shoulder, ref grip, pole);
            Vector3 forearm = grip - elbow;
            Vector3 elbowPlane = Vector3.Cross(elbow - shoulder, forearm);
            Quaternion forearmFrame = Quaternion.LookRotation(elbowPlane, forearm);
            float pronation = 43 * (Ease(0, .145f, t) - Ease(.24f, .60f, t));
            Quaternion turnedForearm = forearmFrame * Quaternion.AngleAxis(pronation, Vector3.up);
            forearms[1].rotation = turnedForearm;

            Quaternion rotation = ImpactRacketRotation(t);
            if (t > 0)
            {
                // Transport the grip from the contact pose with the turning forearm.
                // Blend out the release only once the shuttle has left the strings.
                Quaternion followThrough = turnedForearm * gripInForearm;
                rotation = Quaternion.Slerp(rotation, followThrough, Ease(0, .026f, t));
                rotation = Quaternion.Slerp(rotation, ImpactRacketRotation(-1), Ease(ReturnStart, ReturnEnd, t));
            }
            racket.SetPositionAndRotation(grip + rotation * Vector3.up * GripToStrings, rotation);
            hands[1].rotation = rotation;

            Vector3 leftGrip = contact + new Vector3(-.58f - .21f * coil, -1.48f + .50f * coil - .12f * unwind, -.22f);
            PoseArm(0, torso.TransformPoint(new Vector3(-.205f, .407f, .04f)), ref leftGrip, new Vector3(-.9f, -.2f, .2f));
            hands[0].rotation = torso.rotation;
            for (int i = 0; i < 2; i++)
            {
                float side = i == 0 ? -1 : 1;
                float forwardStep = i == 0 ? .43f : .22f;
                Vector3 ankle = baseContact + Shift * FootShift(i, t, out float lift) + new Vector3(-.25f + side * (.21f + .06f * step),
                    .107f + .295f * air + lift - contact.y, -.50f + side * -.14f + forwardStep * step);
                PoseLeg(i, hips + hipRotation * new Vector3(side * .106f, 0, 0), ankle,
                    side * (13 - 5 * step));
            }
        }

        /// <summary>
        /// How far one foot has carried the shift: the foot on the side of travel leads, the other follows,
        /// each lifting off the floor while it moves so the feet do not slide.
        /// </summary>
        float FootShift(int foot, float t, out float lift)
        {
            bool lead = (foot == 1) == (Shift.x >= 0);
            float half = (MoveEnd - MoveStart) * .58f, back = (ReturnEnd - ReturnStart) * .55f;
            float outStart = lead ? MoveStart : MoveEnd - half, inStart = lead ? ReturnStart : ReturnEnd - back;
            float there = Mathf.InverseLerp(outStart, outStart + half, t);
            float home = Mathf.InverseLerp(inStart, inStart + back, t);
            float height = .07f * Mathf.Min(1, Shift.magnitude / .2f);
            lift = height * (Mathf.Sin(Mathf.PI * there) + Mathf.Sin(Mathf.PI * home));
            return Ease(outStart, outStart + half, t) - Ease(inStart, inStart + back, t);
        }

        Quaternion ImpactRacketRotation(float t)
        {
            Vector3 up = contactRotation * Vector3.up;
            Vector3 normal = launchDirection;
            if (t < 0)
            {
                float preparation = Ease(-.61f, -.2f, t);
                Vector3 cocked = Vector3.Slerp(new Vector3(.18f, .81f, .39f).normalized,
                    new Vector3(.12f, -.40f, -.91f).normalized, preparation);
                up = Vector3.Slerp(cocked, up, Ease(-.19f, 0, t));
                normal = Vector3.Slerp(Vector3.right, launchDirection, Ease(-.23f, 0, t));
            }

            // Forward racket-head speed carries the strings through the impact pose.
            Vector3 pitchAxis = Vector3.Cross(contactRotation * Vector3.up, launchDirection);
            float releaseFade = 1 - Ease(0, .11f, Mathf.Abs(t));
            Quaternion release = Quaternion.AngleAxis(850 * t * releaseFade, pitchAxis);
            Vector3 faceNormal = Vector3.ProjectOnPlane(normal, up).normalized;
            if (faceNormal.sqrMagnitude < .01f) faceNormal = Vector3.Cross(up, Vector3.right).normalized;
            return release * Quaternion.LookRotation(faceNormal, up);
        }

        Vector3 StrikeGrip(float t)
        {
            Vector3 ready = contact + new Vector3(.18f, -1.49f, -.18f);
            Vector3 loaded = contact + new Vector3(.22f, -1.10f, -.63f);
            Vector3 finish = contact + new Vector3(-.56f, -1.42f, .34f);
            if (t < -.21f) return Vector3.Lerp(ready, loaded, Ease(-.60f, -.21f, t));

            // A shared nonzero tangent carries the wrist through the contact frame.
            Vector3 tangent = new Vector3(-.55f, -.65f, 1.1f);
            Vector3 contactGrip = contact + gripFromContact;
            if (t <= 0) return Hermite(loaded, contactGrip, Vector3.zero, tangent * .21f, (t + .21f) / .21f);
            if (t < .20f) return Hermite(contactGrip, finish, tangent * .20f, Vector3.zero, t / .20f);
            Vector3 recovered = ready + Vector3.forward * (.20f * (1 - Ease(ReturnStart, ReturnEnd, t)));
            return Vector3.Lerp(finish, recovered, Ease(.23f, .63f, t));
        }

        Vector3 PoseArm(int index, Vector3 shoulder, ref Vector3 grip, Vector3 pole)
        {
            Vector3 elbow = Joint(shoulder, ref grip, pole, .325f, .315f);
            SmashGeometry.PlaceLimb(sleeves[index], shoulder, Vector3.Lerp(shoulder, elbow, .40f), .145f, .145f);
            SmashGeometry.PlaceLimb(upperArms[index], Vector3.Lerp(shoulder, elbow, .30f), elbow, .088f, .088f);
            SmashGeometry.PlaceLimb(forearms[index], elbow, grip, .076f, .076f);
            hands[index].position = grip;
            return elbow;
        }

        void PoseLeg(int index, Vector3 hip, Vector3 ankle, float yaw)
        {
            Vector3 knee = Joint(hip, ref ankle, Vector3.forward + Vector3.right * (index == 0 ? -.14f : .14f), .435f, .433f);
            SmashGeometry.PlaceLimb(thighs[index], hip, knee, .13f, .125f);
            SmashGeometry.PlaceLimb(shorts[index], hip, Vector3.Lerp(hip, knee, .62f), .175f, .17f);
            SmashGeometry.PlaceLimb(shins[index], knee, ankle, .10f, .095f);
            SmashGeometry.PlaceLimb(socks[index], Vector3.Lerp(knee, ankle, .18f), ankle, .108f, .104f);
            shoes[index].SetPositionAndRotation(ankle, Quaternion.Euler(0, yaw, 0));
        }

        static Vector3 Joint(Vector3 start, ref Vector3 end, Vector3 pole, float upper, float lower)
        {
            Vector3 delta = end - start;
            Vector3 axis = delta.sqrMagnitude > .000001f ? delta.normalized : Vector3.up;
            float reach = Mathf.Clamp(delta.magnitude, Mathf.Abs(upper - lower) + .002f, upper + lower - .002f);
            end = start + axis * reach;
            float along = (reach * reach + upper * upper - lower * lower) / (2 * reach);
            Vector3 bend = Vector3.ProjectOnPlane(pole, axis);
            if (bend.sqrMagnitude < .001f)
                bend = Vector3.Cross(axis, Mathf.Abs(axis.y) < .9f ? Vector3.up : Vector3.right);
            return start + axis * along + bend.normalized * Mathf.Sqrt(Mathf.Max(0, upper * upper - along * along));
        }

        static Material JerseyPrint(SmashGeometry scene)
        {
            // White jersey with a pastel pixel print running diagonally across it.
            uint[] print = { 0xCFE6EE, 0xDCD0EC, 0xF2C8CC, 0xE4F0F4 };
            return scene.Pixels(14, 18, (x, y) =>
            {
                uint h = Hash(x, y, 7);
                float band = Mathf.Abs(x * .9f - y + 4) % 9;
                if (band < 2.4f && h % 2 == 0) return print[h % 4];
                return 0xF7F5F6u;
            });
        }

        static Material Badge(SmashGeometry scene) => scene.Pixels(new[]
        {
            "w.w.w",
            ".n.n.",
            "n.n.n",
        }, new System.Collections.Generic.Dictionary<char, uint>
        {
            ['.'] = 0xF7F5F6, ['n'] = 0x4A5C82, ['w'] = 0xF7F5F6,
        });

        internal static Material Face(SmashGeometry scene, uint skin) => scene.Pixels(new[]
        {
            "..................",
            "...kkk......kkk...",
            "..................",
            "...kkkkk..kkkkk...",
            "...whbbw..wbbhw...",
            "...wbbbw..wbbbw...",
            "....bbb....bbb....",
            "..................",
            "..pp..........pp..",
            "........nn........",
            "..................",
            ".......m..m.......",
            "........mm........",
            "..................",
        }, new System.Collections.Generic.Dictionary<char, uint>
        {
            ['.'] = skin, ['k'] = 0x2A1D22, ['w'] = 0xFBF7F2, ['h'] = 0xFFFFFF,
            ['b'] = 0x5A3424, ['p'] = 0xEDA49A, ['n'] = 0xDFAA8C, ['m'] = 0xA4524C,
        });

        /// <summary>Voxel hair around the .20 × .22 × .20 head box; <paramref name="ends"/> is where the cut starts to thin.</summary>
        internal static void MakeHair(SmashGeometry scene, Transform head, float ends, uint color, uint shine)
        {
            // Around the head box (x ±.10, y −.09….13, z ±.10) with zigzag bangs and tips.
            const float size = .026f;
            var dark = new System.Collections.Generic.List<Vector3>();
            var light = new System.Collections.Generic.List<Vector3>();
            for (int i = 0; i < 10; i++)
                for (int j = 0; j < 10; j++)
                    for (int k = 0; k < 10; k++)
                    {
                        var p = new Vector3(-.117f + i * size, -.09f + j * size, -.117f + k * size);
                        bool inside = Mathf.Abs(p.x) < .09f && p.y < .12f && Mathf.Abs(p.z) < .09f;
                        if (inside) continue;
                        if (Mathf.Abs(p.x) > .1f && Mathf.Abs(p.z) > .1f && p.y > .13f) continue;
                        uint h = Hash(i, j, k);
                        bool front = p.z > .09f;
                        if (front && Mathf.Abs(p.x) < .09f)
                        {
                            // Bangs: zigzag ends just above the eyes.
                            float end = .055f - (Hash(i, 0, 1) % 2) * size;
                            if (p.y < end) continue;
                        }
                        // Uneven ends: below the cut only some strands carry on.
                        if (p.y < ends - size && ends > -.06f) continue;
                        if (p.y < ends && Hash(i, k, 3) % 3 == 0) continue;
                        (h % 9 == 0 ? light : dark).Add(p);
                    }
            scene.Voxels("Hair", dark, size, scene.Color(color), head);
            scene.Voxels("Hair shine", light, size, scene.Color(shine), head);
        }

        internal static uint Hash(int x, int y, int z)
        {
            uint h = (uint)(x * 73856093 ^ y * 19349663 ^ z * 83492791);
            h ^= h >> 13; h *= 0x5BD1E995; h ^= h >> 15;
            return h;
        }

        static float Ease(float from, float to, float t)
        {
            float u = Mathf.InverseLerp(from, to, t);
            return u * u * (3 - 2 * u);
        }

        static Vector3 Hermite(Vector3 a, Vector3 b, Vector3 tangentA, Vector3 tangentB, float u)
        {
            float u2 = u * u, u3 = u2 * u;
            return (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * tangentA
                + (-2 * u3 + 3 * u2) * b + (u3 - u2) * tangentB;
        }

        internal static void MakeRacket(SmashGeometry scene, Transform parent, Material ring, Material strings, Material grip)
        {
            const float width = .107f, height = .148f;
            for (int i = 0; i < 36; i++)
            {
                float a = i * 2 * Mathf.PI / 36, b = (i + 1) * 2 * Mathf.PI / 36;
                scene.Rod("Frame", new Vector3(width * Mathf.Cos(a), height * Mathf.Sin(a), 0),
                    new Vector3(width * Mathf.Cos(b), height * Mathf.Sin(b), 0), .008f, ring, parent);
            }
            for (int i = -4; i <= 4; i++)
            {
                float u = i * .20f;
                float extent = Mathf.Sqrt(1 - u * u);
                scene.Rod("Main string", new Vector3(width * u, -height * extent, 0),
                    new Vector3(width * u, height * extent, 0), StringDiameter, strings, parent);
                scene.Rod("Cross string", new Vector3(-width * extent, height * u, 0),
                    new Vector3(width * extent, height * u, 0), StringDiameter, strings, parent);
            }
            scene.Rod("Shaft", new Vector3(0, -height, 0), new Vector3(0, -.48f, 0), .010f, ring, parent);
            scene.Rod("Handle", new Vector3(0, -.46f, 0), new Vector3(0, -.62f, 0), .028f, grip, parent);
        }
    }
}
