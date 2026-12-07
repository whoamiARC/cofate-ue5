#pragma once

#include "Animation/AnimInstance.h"
#include "CofateLocomotionInstance.generated.h"

class UAnimSequence;
class USkeletalMesh;

UCLASS()
class COFATECORE_API UCofateLocomotionInstance : public UAnimInstance
{
    GENERATED_BODY()

public:
    UCofateLocomotionInstance();
    bool Supports(const USkeletalMesh& Mesh) const;
    FVector GetWalkDisplacement() const;

protected:
    virtual FAnimInstanceProxy* CreateAnimInstanceProxy() override;
    virtual void DestroyAnimInstanceProxy(FAnimInstanceProxy* InProxy) override;

private:
    friend struct FCofateLocomotionProxy;

    UPROPERTY() TObjectPtr<UAnimSequence> Idle;
    UPROPERTY() TObjectPtr<UAnimSequence> Walk;
};
