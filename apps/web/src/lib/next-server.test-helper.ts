/** Test-only: import first. Supplies what only the Next server build has (`server-only`, React `cache`). */
import Module from 'node:module';
import React from 'react';

const loader = Module as unknown as {
  _load: (request: string, ...rest: unknown[]) => unknown;
};
const load = loader._load;
loader._load = (request, ...rest) => (request === 'server-only' ? {} : load(request, ...rest));

const react = React as unknown as { cache?: <Fn>(fn: Fn) => Fn };
react.cache ??= (fn) => fn;
