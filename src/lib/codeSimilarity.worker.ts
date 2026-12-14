import { analyzeCodeSimilarity } from './codeSimilarity';

self.addEventListener('message', ({ data }: MessageEvent<Parameters<typeof analyzeCodeSimilarity>>) => {
  try {
    self.postMessage({ result: analyzeCodeSimilarity(...data) });
  } catch {
    self.postMessage({ error: 'Could not compare the current code snapshots.' });
  }
});
