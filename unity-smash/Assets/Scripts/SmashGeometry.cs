using UnityEngine;

namespace SmashLab
{
    internal sealed class SmashGeometry
    {
        readonly Transform root;
        readonly Shader shader;
        readonly Mesh box, sphere, cylinder, cone;

        public SmashGeometry(Transform root)
        {
            this.root = root;
            shader = Resources.Load<Shader>("SmashSurface");
            box = PrimitiveMesh(PrimitiveType.Cube);
            sphere = PrimitiveMesh(PrimitiveType.Sphere);
            cylinder = PrimitiveMesh(PrimitiveType.Cylinder);
            cone = FeatherSkirt();
        }

        public Material Color(uint rgb)
        {
            return new Material(shader)
            {
                color = new Color32((byte)(rgb >> 16), (byte)(rgb >> 8), (byte)rgb, 255)
            };
        }

        /// <summary>Pixel art drawn from text rows: the first row is the top, each character a palette key.</summary>
        public Material Pixels(string[] rows, System.Collections.Generic.Dictionary<char, uint> palette)
        {
            int width = rows[0].Length, height = rows.Length;
            return Pixels(width, height, (x, y) => palette[rows[height - 1 - y][x]]);
        }

        /// <summary>Pixel art from a function of the pixel, with y = 0 at the bottom row.</summary>
        public Material Pixels(int width, int height, System.Func<int, int, uint> color)
        {
            var texture = new Texture2D(width, height, TextureFormat.RGBA32, false)
            {
                filterMode = FilterMode.Point,
                wrapMode = TextureWrapMode.Clamp
            };
            var pixels = new Color32[width * height];
            for (int y = 0; y < height; y++)
                for (int x = 0; x < width; x++)
                {
                    uint rgb = color(x, y);
                    pixels[y * width + x] = new Color32((byte)(rgb >> 16), (byte)(rgb >> 8), (byte)rgb, 255);
                }
            texture.SetPixels32(pixels);
            texture.Apply(false, true);
            return new Material(shader) { mainTexture = texture };
        }

        public Transform Group(string name, Transform parent = null)
        {
            var item = new GameObject(name).transform;
            item.SetParent(parent ? parent : root, false);
            return item;
        }

        public Transform Box(string name, Vector3 center, Vector3 scale, Material material, Transform parent = null) =>
            Shape(name, box, center, scale, material, parent);

        public Transform Ball(string name, Vector3 center, Vector3 scale, Material material, Transform parent = null) =>
            Shape(name, sphere, center, scale, material, parent);

        /// <summary>A flat picture facing local +z, unmirrored for a viewer in front of it.</summary>
        public Transform Decal(string name, Vector3 center, Vector2 size, Material material, Transform parent) =>
            Shape(name, decal ? decal : decal = FrontQuad(), center, new Vector3(size.x, size.y, 1), material, parent);

        /// <summary>Cubes of one size merged into a single mesh, in the parent's local space.</summary>
        public Transform Voxels(string name, System.Collections.Generic.IList<Vector3> centers, float size,
            Material material, Transform parent)
        {
            var vertices = new Vector3[centers.Count * 24];
            var normals = new Vector3[vertices.Length];
            var triangles = new int[centers.Count * 36];
            for (int c = 0; c < centers.Count; c++)
                for (int f = 0; f < 6; f++)
                {
                    Vector3 n = CubeNormals[f];
                    Vector3 u = f == 2 || f == 3 ? Vector3.right : Vector3.forward;
                    Vector3 v = Vector3.Cross(n, u);
                    int k = (c * 6 + f) * 4;
                    for (int i = 0; i < 4; i++)
                    {
                        float a = (i & 1) == 0 ? -.5f : .5f, b = i < 2 ? -.5f : .5f;
                        vertices[k + i] = centers[c] + (n * .5f + u * a + v * b) * size;
                        normals[k + i] = n;
                    }
                    int t = (c * 6 + f) * 6;
                    // Clockwise seen from outside, which Unity renders as the front face.
                    triangles[t] = k; triangles[t + 1] = k + 1; triangles[t + 2] = k + 2;
                    triangles[t + 3] = k + 1; triangles[t + 4] = k + 3; triangles[t + 5] = k + 2;
                }
            var mesh = new Mesh { name = name, vertices = vertices, normals = normals, triangles = triangles };
            mesh.RecalculateBounds();
            return Shape(name, mesh, Vector3.zero, Vector3.one, material, parent);
        }

        static readonly Vector3[] CubeNormals =
            { Vector3.right, Vector3.left, Vector3.forward, Vector3.back, Vector3.up, Vector3.down };

        Mesh decal;

        static Mesh FrontQuad()
        {
            // Seen from +z, screen right is world -x: u runs toward -x so the picture is not mirrored.
            var mesh = new Mesh
            {
                name = "Front decal",
                vertices = new[] { new Vector3(.5f, -.5f), new Vector3(-.5f, -.5f), new Vector3(.5f, .5f), new Vector3(-.5f, .5f) },
                uv = new[] { new Vector2(0, 0), new Vector2(1, 0), new Vector2(0, 1), new Vector2(1, 1) },
                normals = new[] { Vector3.forward, Vector3.forward, Vector3.forward, Vector3.forward },
                triangles = new[] { 2, 3, 1, 2, 1, 0 }
            };
            mesh.RecalculateBounds();
            return mesh;
        }

        public Transform Skirt(Material material, Transform parent) =>
            Shape("Feather skirt", cone, Vector3.zero, Vector3.one, material, parent);

        public Transform Rod(string name, Vector3 a, Vector3 b, float diameter, Material material, Transform parent = null)
        {
            var item = Shape(name, cylinder, Vector3.zero, Vector3.one, material, parent);
            PlaceRod(item, a, b, diameter);
            return item;
        }

        public static void PlaceRod(Transform item, Vector3 a, Vector3 b, float diameter)
        {
            Vector3 axis = b - a;
            item.SetLocalPositionAndRotation((a + b) * 0.5f, Quaternion.FromToRotation(Vector3.up, axis));
            item.localScale = new Vector3(diameter, axis.magnitude * 0.5f, diameter);
        }

        public static void PlaceLimb(Transform item, Vector3 a, Vector3 b, float width, float depth)
        {
            Vector3 axis = b - a;
            item.SetPositionAndRotation((a + b) * 0.5f, Quaternion.FromToRotation(Vector3.up, axis));
            item.localScale = new Vector3(width, axis.magnitude + width * 0.48f, depth);
        }

        static Mesh PrimitiveMesh(PrimitiveType type)
        {
            var temporary = GameObject.CreatePrimitive(type);
            temporary.SetActive(false);
            Mesh mesh = temporary.GetComponent<MeshFilter>().sharedMesh;
            Object.Destroy(temporary);
            return mesh;
        }

        Transform Shape(string name, Mesh mesh, Vector3 center, Vector3 scale, Material material, Transform parent)
        {
            Transform item = Group(name, parent);
            item.localPosition = center;
            item.localScale = scale;
            item.gameObject.AddComponent<MeshFilter>().sharedMesh = mesh;
            item.gameObject.AddComponent<MeshRenderer>().sharedMaterial = material;
            return item;
        }

        static Mesh FeatherSkirt()
        {
            const int count = 16;
            var vertices = new Vector3[count * 4];
            var triangles = new int[count * 12];
            for (int i = 0; i < count; i++)
            {
                float a = (i - 0.48f) * 2 * Mathf.PI / count;
                float b = (i + 0.48f) * 2 * Mathf.PI / count;
                int v = i * 4;
                vertices[v] = FeatherEdge(a, 0.012f, -0.022f);
                vertices[v + 1] = FeatherEdge(b, 0.012f, -0.022f);
                vertices[v + 2] = FeatherEdge(a + 0.08f, 0.033f, -0.082f);
                vertices[v + 3] = FeatherEdge(b + 0.08f, 0.033f, -0.082f);
                int t = i * 12;
                triangles[t] = v; triangles[t + 1] = v + 2; triangles[t + 2] = v + 1;
                triangles[t + 3] = v + 1; triangles[t + 4] = v + 2; triangles[t + 5] = v + 3;
                triangles[t + 6] = v + 1; triangles[t + 7] = v + 2; triangles[t + 8] = v;
                triangles[t + 9] = v + 3; triangles[t + 10] = v + 2; triangles[t + 11] = v + 1;
            }
            // Two sides share vertices. RecalculateNormals would cancel their opposing normals.
            var normals = new Vector3[vertices.Length];
            for (int i = 0; i < vertices.Length; i++)
                normals[i] = new Vector3(vertices[i].x, vertices[i].y, -0.35f *
                    new Vector2(vertices[i].x, vertices[i].y).magnitude).normalized;
            var mesh = new Mesh { name = "Sixteen feathers", vertices = vertices, triangles = triangles, normals = normals };
            mesh.RecalculateBounds();
            return mesh;
        }

        static Vector3 FeatherEdge(float angle, float radius, float depth) =>
            new Vector3(Mathf.Cos(angle) * radius, Mathf.Sin(angle) * radius, depth);
    }
}
