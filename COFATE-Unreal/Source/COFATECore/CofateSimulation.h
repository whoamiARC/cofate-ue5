#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "Interfaces/IHttpRequest.h"
#include "CofateSimulation.generated.h"

class ACofateCharacter;
class ACofateEnvironment;

UCLASS(ClassGroup=(COFATE), meta=(BlueprintSpawnableComponent))
class COFATECORE_API UCofateSimulation : public UActorComponent
{
    GENERATED_BODY()

public:
    UCofateSimulation();
    void Connect(const ACofateEnvironment& Environment, const FString& SceneAssetId);
    virtual void EndPlay(const EEndPlayReason::Type Reason) override;
    virtual void TickComponent(float Delta, ELevelTick Kind, FActorComponentTickFunction* TickFunction) override;

    UPROPERTY(BlueprintReadOnly, Category="COFATE") double SimulatedSeconds = 0;
    UPROPERTY(BlueprintReadOnly, Category="COFATE") bool bConnected = false;
    UPROPERTY(BlueprintReadOnly, Category="COFATE") FString SceneId;
    UPROPERTY(EditAnywhere, Category="COFATE") TSubclassOf<ACofateCharacter> ResidentClass;

private:
    void Poll();
    void SendSpeechAnchors();
    void OnResponse(FHttpRequestPtr Sent, FHttpResponsePtr Response, bool bSuccess);
    UPROPERTY() TMap<FString, TObjectPtr<ACofateCharacter>> Residents;
    UPROPERTY() TMap<int32, TSubclassOf<AActor>> ResidentVisuals;
    TSet<int32> MissingVisualsReported;
    FHttpRequestPtr Request;
    FString Endpoint, Credential, WorldId, ExpectedSceneAssetId;
    double LastFrameRealSeconds = -1;
    float PollTime = 0;
    float SpeechAnchorTime = 0;
    float Rate = 1;
    int64 Revision = -1;
    bool bRunning = false;
    bool bDiagnosticFloor = true;
};
