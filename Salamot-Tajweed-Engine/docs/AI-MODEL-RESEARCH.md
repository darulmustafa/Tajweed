# Superseded: third-party model research

This file previously documented a third-party recitation SDK investigation. **That approach
is not part of STE and must not be integrated.** The current product decision is to use only
a project-owned, in-process model with network access disabled.

There is no third-party SDK loaded by the application, no remote inference endpoint, and no
fallback provider. The relevant implementation contract and safeguards are documented in
[`LOCAL-ENGINE.md`](LOCAL-ENGINE.md) and
[`MODULE-INTERFACES.md`](MODULE-INTERFACES.md#4-local-recitation-engine).

The local engine groundwork does not yet include trained model weights or real recitation
analysis. Do not treat this historical research page as evidence of an available model or
accuracy claim.
