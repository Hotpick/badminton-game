using System;
using UnityEngine;

namespace SmashLab
{
    /// <summary>
    /// The opponent who lifts the shuttle for the smash. The motion is the main game's AthletePose lift,
    /// recorded by Verification/bake-feeder.mjs; this class only dresses the joints in voxel blocks.
    /// </summary>
    internal sealed class SmashFeeder
    {
        sealed class Recording
        {
            public int ticksPerSecond, contactFrame;
            public string[] joints;
            public float[] contact, positions;

            // The project ships without Unity's JSON module; the recording is flat enough to read by key.
            public static Recording Parse(string json) => new Recording
            {
                ticksPerSecond = (int)Numbers(json, "ticksPerSecond")[0],
                contactFrame = (int)Numbers(json, "contactFrame")[0],
                joints = Array.ConvertAll(Value(json, "joints").Trim('[', ']').Split(','), name => name.Trim().Trim('"')),
                contact = Numbers(json, "contact"),
                positions = Numbers(json, "positions"),
            };

            static string Value(string json, string key)
            {
                int start = json.IndexOf($"\"{key}\":", StringComparison.Ordinal) + key.Length + 3;
                int end = json[start] == '[' ? json.IndexOf(']', start) + 1 : json.IndexOfAny(new[] { ',', '}' }, start);
                return json.Substring(start, end - start);
            }

            static float[] Numbers(string json, string key) => Array.ConvertAll(
                Value(json, key).Trim('[', ']').Split(','),
                text => float.Parse(text, System.Globalization.CultureInfo.InvariantCulture));
        }

        const int HipL = 0, HipR = 1, KneeL = 2, KneeR = 3, FootL = 4, FootR = 5, ToeL = 6, ToeR = 7,
            ShL = 8, ShR = 9, ElbowL = 10, ElbowR = 11, HandL = 12, HandR = 13, Head = 14, RacketHead = 15;
        const int JointCount = 16;
        const uint Skin = 0xD9A57C;
        // The idle stance breathes, so the end of the recording is blended back into its start.
        const int BlendFrames = 30;

        readonly Recording take;
        readonly Vector3[] joints = new Vector3[JointCount];
        readonly Transform pelvis, torso, head, racket;
        readonly Transform[] upperArms = new Transform[2], forearms = new Transform[2], hands = new Transform[2], sleeves = new Transform[2];
        readonly Transform[] thighs = new Transform[2], shorts = new Transform[2], shins = new Transform[2], socks = new Transform[2], shoes = new Transform[2];

        /// <summary>The racket head at the feed, in court coordinates.</summary>
        public CourtPoint Contact => new CourtPoint(take.contact[0], take.contact[1], take.contact[2]);
        public float SecondsBeforeContact => (float)take.contactFrame / take.ticksPerSecond;
        public float SecondsAfterContact => (float)(FrameCount - 1 - take.contactFrame) / take.ticksPerSecond;
        int FrameCount => take.positions.Length / (JointCount * 3);

        public SmashFeeder(SmashGeometry scene)
        {
            take = Recording.Parse(Resources.Load<TextAsset>("FeederLift").text);
            Debug.Assert(take.joints.Length == JointCount && take.joints[RacketHead] == "racketHead", "Unexpected feeder recording.");

            // P2 colours from the main game: coral jersey, dark shorts.
            var root = scene.Group("Feeder (P2)");
            Material skin = scene.Color(Skin);
            Material shirt = scene.Color(0xFF6A5A);
            Material shirtDark = scene.Color(0xB8443A);
            Material trim = scene.Color(0xFFF1D8);
            Material shortsFabric = scene.Color(0x3A1D1D);
            Material shoeUpper = scene.Color(0xF2F2F2);
            Material sole = scene.Color(0x4B4F57);

            pelvis = scene.Box("Shorts / hips", Vector3.zero, new Vector3(.32f, .20f, .21f), shortsFabric, root);
            torso = scene.Group("Jersey", root);
            scene.Box("Jersey body", new Vector3(0, .25f, 0), new Vector3(.34f, .44f, .20f), shirt, torso);
            scene.Box("Jersey hem", new Vector3(0, .05f, 0), new Vector3(.346f, .05f, .206f), shirtDark, torso);
            scene.Box("Collar", new Vector3(0, .475f, 0), new Vector3(.15f, .03f, .13f), trim, torso);
            scene.Box("Neck", new Vector3(0, .52f, 0), new Vector3(.085f, .10f, .085f), skin, torso);
            for (int i = 0; i < 2; i++)
            {
                float side = i == 0 ? -1 : 1;
                scene.Box("Side panel", new Vector3(side * .168f, .24f, 0), new Vector3(.014f, .34f, .204f), shirtDark, torso);
            }

            head = scene.Group("Head", root);
            scene.Box("Head", new Vector3(0, .02f, 0), new Vector3(.20f, .22f, .20f), skin, head);
            scene.Decal("Face", new Vector3(0, -.015f, .1005f), new Vector2(.18f, .14f), SmashAthlete.Face(scene, Skin), head);
            SmashAthlete.MakeHair(scene, head, .03f, 0x15110E, 0x2A211C);

            for (int i = 0; i < 2; i++)
            {
                sleeves[i] = scene.Box("Sleeve", Vector3.zero, Vector3.one, shirt, root);
                scene.Box("Sleeve cuff", new Vector3(0, .41f, 0), new Vector3(1.06f, .16f, 1.06f), shirtDark, sleeves[i]);
                upperArms[i] = scene.Box("Upper arm", Vector3.zero, Vector3.one, skin, root);
                forearms[i] = scene.Box("Forearm", Vector3.zero, Vector3.one, skin, root);
                hands[i] = scene.Box("Hand", Vector3.zero, new Vector3(.072f, .095f, .05f), skin, root);
                thighs[i] = scene.Box("Thigh", Vector3.zero, Vector3.one, skin, root);
                shorts[i] = scene.Box("Shorts / leg", Vector3.zero, Vector3.one, shortsFabric, root);
                shins[i] = scene.Box("Shin", Vector3.zero, Vector3.one, skin, root);
                socks[i] = scene.Box("Sock", Vector3.zero, Vector3.one, trim, root);
                shoes[i] = scene.Group("Court shoe", root);
                scene.Box("Shoe upper", new Vector3(0, .06f, .06f), new Vector3(.12f, .085f, .25f), shoeUpper, shoes[i]);
                scene.Box("Outsole", new Vector3(0, .0175f, .062f), new Vector3(.13f, .035f, .265f), sole, shoes[i]);
                scene.Box("Shoe stripe", new Vector3(0, .055f, .06f), new Vector3(.124f, .012f, .14f), shirt, shoes[i]);
            }

            racket = scene.Group("Feeder racket", root);
            SmashAthlete.MakeRacket(scene, racket, scene.Color(0x5FA8D3), scene.Color(0xD6E4DF), sole);
            Sample(-SecondsBeforeContact);
        }

        /// <summary>Pose at a time relative to the feed: the stance before the recording, the recovery after it.</summary>
        public void Sample(float secondsFromContact)
        {
            float frame = Mathf.Clamp(take.contactFrame + secondsFromContact * take.ticksPerSecond, 0, FrameCount - 1);
            int a = Mathf.Min(Mathf.FloorToInt(frame), FrameCount - 2);
            float u = frame - a;
            float blend = 1 - Mathf.SmoothStep(0, 1, frame / BlendFrames);
            for (int j = 0; j < JointCount; j++)
            {
                Vector3 p = Vector3.Lerp(Joint(a, j), Joint(a + 1, j), u);
                joints[j] = Vector3.Lerp(p, Joint(FrameCount - 1, j), blend);
            }

            Vector3 hips = (joints[HipL] + joints[HipR]) * .5f;
            Vector3 shoulders = (joints[ShL] + joints[ShR]) * .5f;
            Vector3 up = (shoulders - hips).normalized;
            Vector3 hipForward = Vector3.Cross(joints[HipR] - joints[HipL], Vector3.up);
            pelvis.SetPositionAndRotation(hips + Vector3.down * .03f, Quaternion.LookRotation(hipForward, Vector3.up));
            // The recording's shoulders sit .555 m above the hips; the jersey is built for that span.
            Vector3 chestForward = Vector3.Cross(joints[ShR] - joints[ShL], up);
            torso.SetPositionAndRotation(hips, Quaternion.LookRotation(chestForward, up));
            torso.localScale = new Vector3(1, Vector3.Distance(hips, shoulders) / .50f, 1);

            Vector3 neck = shoulders + up * .06f;
            Vector3 headUp = (joints[Head] - neck).normalized;
            head.SetPositionAndRotation(joints[Head], Quaternion.LookRotation(Vector3.ProjectOnPlane(chestForward, headUp), headUp));

            for (int i = 0; i < 2; i++)
            {
                Vector3 shoulder = joints[i == 0 ? ShL : ShR], elbow = joints[i == 0 ? ElbowL : ElbowR], hand = joints[i == 0 ? HandL : HandR];
                SmashGeometry.PlaceLimb(sleeves[i], shoulder, Vector3.Lerp(shoulder, elbow, .40f), .145f, .145f);
                SmashGeometry.PlaceLimb(upperArms[i], Vector3.Lerp(shoulder, elbow, .30f), elbow, .088f, .088f);
                SmashGeometry.PlaceLimb(forearms[i], elbow, hand, .076f, .076f);
                hands[i].SetPositionAndRotation(hand, Quaternion.FromToRotation(Vector3.up, hand - elbow));

                Vector3 hip = joints[i == 0 ? HipL : HipR], knee = joints[i == 0 ? KneeL : KneeR], foot = joints[i == 0 ? FootL : FootR];
                Vector3 ankle = foot + Vector3.up * .09f;
                SmashGeometry.PlaceLimb(thighs[i], hip, knee, .13f, .125f);
                SmashGeometry.PlaceLimb(shorts[i], hip, Vector3.Lerp(hip, knee, .55f), .175f, .17f);
                SmashGeometry.PlaceLimb(shins[i], knee, ankle, .10f, .095f);
                SmashGeometry.PlaceLimb(socks[i], Vector3.Lerp(knee, ankle, .72f), ankle, .106f, .102f);
                Vector3 toe = Vector3.ProjectOnPlane(joints[i == 0 ? ToeL : ToeR], Vector3.up);
                shoes[i].SetPositionAndRotation(foot - toe.normalized * .07f, Quaternion.LookRotation(toe, Vector3.up));
            }

            // The handle runs from the hand to the head; the face looks over the net.
            Vector3 shaft = (joints[RacketHead] - joints[HandR]).normalized;
            Vector3 face = Vector3.ProjectOnPlane(Vector3.back + Vector3.up * .6f, shaft);
            racket.SetPositionAndRotation(joints[RacketHead], Quaternion.LookRotation(face, shaft));
        }

        Vector3 Joint(int frame, int joint)
        {
            int k = (frame * JointCount + joint) * 3;
            float x = take.positions[k], y = take.positions[k + 1], z = take.positions[k + 2];
            // Toe directions are vectors; the rest are points. Both map court (x, y, z) to Unity (x, z, −y).
            return new Vector3(x, z, -y);
        }
    }
}
