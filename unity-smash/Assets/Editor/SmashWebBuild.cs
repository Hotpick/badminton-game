using System.IO;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;

namespace SmashLab
{
    public static class SmashWebBuild
    {
        [MenuItem("Smash Lab/Build Web")]
        public static void Build()
        {
            if (!BuildPipeline.IsBuildTargetSupported(BuildTargetGroup.WebGL, BuildTarget.WebGL))
                throw new BuildFailedException("Install Unity's Web Build Support module.");

            PlayerSettings.productName = "Smash Lab";
            PlayerSettings.defaultWebScreenWidth = 1280;
            PlayerSettings.defaultWebScreenHeight = 720;
            // Keep the output compatible with a basic local HTTP server.
            PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Disabled;
            var options = new BuildPlayerOptions
            {
                scenes = new[] { "Assets/Scenes/Smash.unity" },
                locationPathName = Path.GetFullPath("Build/Web"),
                target = BuildTarget.WebGL,
                options = BuildOptions.None
            };
            var report = BuildPipeline.BuildPlayer(options);
            if (report.summary.result != BuildResult.Succeeded)
                throw new BuildFailedException($"Web build failed: {report.summary.result}");
        }
    }
}
