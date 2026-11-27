/**
 * 컨테이너 안에서 도는 무료 임베딩: multilingual-e5-small(384차원, q8, CPU). 외부 호출 0번 (설계서 L-05).
 * 모델 파일은 Docker 이미지를 만들 때 넣어 두므로 실행 중에는 인터넷이 필요 없다.
 * transformers.js는 이미지 안에만 설치한다(개발 PC에는 없어도 테스트가 돈다): 동적 import.
 */
import type { Embedder } from '@dmi/core';

type Extractor = (texts: string[], o: { pooling: 'mean'; normalize: boolean }) => Promise<{ data: Float32Array; dims: number[] }>;
type Loader = () => Promise<Extractor>;

export const E5_MODEL = 'Xenova/multilingual-e5-small';

/** 실제 모델 로더: 모델 폴더(DMI_MODEL_DIR)만 쓰고 원격 다운로드는 끈다 */
export function transformersLoader(modelDir: string): Loader {
  return async () => {
    const name = '@huggingface/transformers';
    const t = (await import(/* @vite-ignore */ name)) as {
      env: { localModelPath: string; cacheDir: string; allowRemoteModels: boolean };
      pipeline: (task: string, model: string, o: { dtype: string }) => Promise<Extractor>;
    };
    t.env.localModelPath = modelDir;
    t.env.cacheDir = modelDir;
    t.env.allowRemoteModels = false;
    return t.pipeline('feature-extraction', E5_MODEL, { dtype: 'q8' });
  };
}

/** e5는 접두어가 성능을 좌우한다: 문서 "passage: ", 검색어 "query: " */
export function e5Embedder(load: Loader, batch = 16): Embedder {
  let ready: Promise<Extractor> | null = null;
  return {
    space: { model: 'e5-small-q8', dimensions: 384 },
    async embed(texts, purpose, opts) {
      ready ??= load();
      const run = await ready;
      const prefix = purpose === 'query' ? 'query: ' : 'passage: ';
      const vectors: Float32Array[] = [];
      let tokens = 0;
      for (let i = 0; i < texts.length; i += batch) {
        const part = texts.slice(i, i + batch).map((t, j) => {
          const title = opts?.titles?.[i + j];
          const s = `${prefix}${title ? `${title}\n` : ''}${t}`.slice(0, 2000);
          tokens += Math.ceil(s.length / 3);
          return s;
        });
        const out = await run(part, { pooling: 'mean', normalize: true });
        const dim = out.dims.at(-1) ?? 384;
        for (let k = 0; k < part.length; k++) vectors.push(Float32Array.from(out.data.subarray(k * dim, (k + 1) * dim)));
      }
      return { vectors, neurons: 0, inputTokens: tokens };
    },
  };
}
