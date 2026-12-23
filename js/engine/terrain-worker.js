import { renderTerrain } from './terrain.js';

self.onmessage = (e) => {
  const data = renderTerrain(e.data);
  self.postMessage({ width: e.data.width, height: e.data.height, data }, [data.buffer]);
};
