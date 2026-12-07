using UnrealBuildTool;

public class COFATECore : ModuleRules
{
    public COFATECore(ReadOnlyTargetRules Target) : base(Target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
        PublicDependencyModuleNames.AddRange(new [] { "Core", "CoreUObject", "Engine", "InputCore" });
        PrivateDependencyModuleNames.AddRange(new [] {
            "HTTP", "Json", "NavigationSystem", "ProceduralMeshComponent", "PixelStreaming2", "PixelStreaming2Core",
            "HairStrandsCore"
        });
    }
}
