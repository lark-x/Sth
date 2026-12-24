import { comfyRuntime, describeComfyParameters, runComfy } from './provider-comfy.ts';
import { describeGptParameters, gptRuntime, routerGptRuntime, runGpt } from './provider-router.ts';
import {
  ArtServiceError,
  extractPrimitiveParameters,
  validatedArtImage,
  type ArtCapabilities,
  type ArtImageRequest,
  type ArtImageResult,
  type ArtMethod,
  type ArtProviderParameters,
  type ArtReferenceImage,
  type ArtRouterProtocol,
  type ArtRuntime,
  type ArtServiceId,
  type ArtServiceInfo,
  type StoredArtRouter,
} from './provider-types.ts';

export {
  ArtServiceError,
  validatedArtImage,
  type ArtCapabilities,
  type ArtImageRequest,
  type ArtImageResult,
  type ArtMethod,
  type ArtProviderParameters,
  type ArtReferenceImage,
  type ArtRouterProtocol,
  type ArtRuntime,
  type ArtServiceId,
  type ArtServiceInfo,
  type StoredArtRouter,
};

export function artRuntime(env: NodeJS.ProcessEnv = process.env, router?: StoredArtRouter): ArtRuntime {
  const comfy = comfyRuntime(env);
  const gpt = router?.baseUrl?.trim() && router?.model?.trim() ? routerGptRuntime(router) : gptRuntime(env);
  const gptLabel = gpt.runtime?.source === 'router' ? '模型路由' : 'GPT Image';
  const services: ArtServiceInfo[] = [
    {
      id: 'comfyui',
      label: 'ComfyUI',
      available: Boolean(comfy.runtime),
      capabilities: {
        generate: Boolean(comfy.runtime),
        edit: Boolean(comfy.runtime?.editWorkflow),
        redraw: Boolean(comfy.runtime),
        multi: Boolean(comfy.runtime),
      },
      message: comfy.message,
    },
    {
      id: 'gpt-image',
      label: gptLabel,
      available: Boolean(gpt.runtime),
      capabilities: { generate: Boolean(gpt.runtime), edit: Boolean(gpt.runtime), redraw: Boolean(gpt.runtime), multi: Boolean(gpt.runtime) },
      message: gpt.message,
    },
  ];
  return {
    services,
    ...(comfy.runtime ? { comfy: comfy.runtime } : {}),
    ...(gpt.runtime ? { gpt: gpt.runtime } : {}),
    describe(service, parameters = {}) {
      if (service === 'comfyui' && comfy.runtime) {
        return describeComfyParameters(comfy.runtime, parameters);
      }
      if (service === 'gpt-image' && gpt.runtime) {
        return describeGptParameters(gpt.runtime, parameters);
      }
      return extractPrimitiveParameters(parameters);
    },
  };
}

export async function generateArtImage(service: ArtServiceId, input: ArtImageRequest,
  env: NodeJS.ProcessEnv = process.env, router?: StoredArtRouter): Promise<ArtImageResult> {
  const runtime = artRuntime(env, router);
  if (service === 'comfyui') {
    if (!runtime.comfy) throw new ArtServiceError('unsupported', 'ComfyUI 尚未配置。');
    return runComfy(runtime.comfy, input, env);
  }
  if (!runtime.gpt) throw new ArtServiceError('unsupported', '尚未配置绘图服务或模型路由。');
  return runGpt(runtime.gpt, input);
}
