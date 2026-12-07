#include "CofateRenderFrame.h"

#if WITH_DEV_AUTOMATION_TESTS
#include "Misc/AutomationTest.h"

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FCofateRenderFrameTest, "COFATE.Protocol.RenderFrame",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)

bool FCofateRenderFrameTest::RunTest(const FString&)
{
    const FString World = TEXT("730faba2-755f-4bad-8335-b9e9cbf40a31");
    const FString Payload = TEXT(R"({
        "protocol_version": 1,
        "coordinate_space": "cofate-metres-xz",
        "world_id": "730faba2-755f-4bad-8335-b9e9cbf40a31",
        "asset_id": "compact-loft-dorm",
        "revision": 42,
        "sim_time": 1796400000.25,
        "scale": 30,
        "running": true,
        "agents": [{
            "id": "57b7a556-acfe-4436-8d06-1d08ab5cd6df",
            "name": "Resident",
            "position": [1.25, -0.5],
            "heading": 1.5707963267948966,
            "action": "sit",
            "appearance": 3,
            "seat": [1.25, 0.45, -0.5]
        }]
    })");

    FCofateRenderFrame Frame;
    if (!TestTrue(TEXT("Accept the configured world's versioned frame"), FCofateRenderFrame::Decode(Payload, World, Frame))) return false;
    TestEqual(TEXT("Select the stable scene asset ID"), Frame.SceneAssetId, FString(TEXT("compact-loft-dorm")));
    TestEqual(TEXT("Read the authoritative revision"), Frame.Revision, int64(42));
    TestEqual(TEXT("Read the configured time scale"), Frame.Rate, 30.0);
    TestEqual(TEXT("Read one resident"), Frame.Residents.Num(), 1);
    if (Frame.Residents.Num() != 1) return false;

    const FCofateRenderResident& Resident = Frame.Residents[0];
    TestTrue(TEXT("Convert ground metres to centimetres on Unreal axes"), Resident.Ground.Equals(FVector(-50, 125, 0)));
    TestTrue(TEXT("Convert the seat with the supplied height"), Resident.Performance.bHasSeat && Resident.Performance.Seat.Equals(FVector(-50, 125, 45)));
    TestTrue(TEXT("Convert heading from radians to Unreal yaw"), FMath::IsNearlyEqual(Resident.Yaw, 90.0f));

    const FString WrongVersion = Payload.Replace(TEXT("\"protocol_version\": 1"), TEXT("\"protocol_version\": 2"));
    const FString InvalidPosition = Payload.Replace(TEXT("[1.25, -0.5]"), TEXT("[1.25, null]"));
    TestFalse(TEXT("Reject unsupported versions"), FCofateRenderFrame::Decode(WrongVersion, World, Frame));
    TestFalse(TEXT("Reject a corrupt coordinate"), FCofateRenderFrame::Decode(InvalidPosition, World, Frame));
    TestFalse(TEXT("Reject a frame for another world"), FCofateRenderFrame::Decode(Payload, TEXT("other"), Frame));
    TestEqual(TEXT("Keep the previous state on error"), Frame.Revision, int64(42));
    return true;
}
#endif
