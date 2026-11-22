import type { User } from '@dmi/core';
import type { Deps } from './deps';

export type AppEnv = {
  Bindings: Record<string, unknown>;
  Variables: { deps: Deps; user?: User; token?: string };
};
