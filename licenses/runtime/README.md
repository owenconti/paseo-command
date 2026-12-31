# Supplemental notices for the standalone daemon

The package inventory in `Contents/Resources/daemon/notices.json` records the pinned versions and the files that accompany them. These upstream texts fill gaps in the published npm tarballs.

- `opencode.txt` accompanies the [OpenCode SDK 1.14.46](https://github.com/anomalyco/opencode/blob/v1.14.46/LICENSE) and [OpenCode client, protocol and schema 2.0.10](https://github.com/anomalyco/opencode/blob/v2.0.10/LICENSE). The license texts match.
- `sherpa-onnx.txt` accompanies the [Node module 1.12.28](https://github.com/k2-fsa/sherpa-onnx/blob/v1.12.28/LICENSE) and [arm64 package 1.13.8](https://github.com/k2-fsa/sherpa-onnx/blob/v1.13.8/LICENSE). The license texts match.
- `onnxruntime.txt` and `onnxruntime-notices.txt` are Microsoft’s [license](https://github.com/microsoft/onnxruntime/blob/v1.28.2/LICENSE) and [third-party notices](https://github.com/microsoft/onnxruntime/blob/v1.28.2/ThirdPartyNotices.txt) for the included ONNX Runtime 1.28.2 library.

When updating the runtime lockfile, verify these versions and the ONNX Runtime version from the native library’s `OrtGetApiBase` interface.
