import type { StorageEnvelope } from '@pawge/contracts';
import { MemoryStorageBackend, describeStorageBackendConformance } from '../../src/index.js';

/** 违规：无视 expectedRevision，后写覆盖先写 */
class Overwriting extends MemoryStorageBackend {
  override put(key: string, envelope: StorageEnvelope): Promise<boolean> {
    return super.delete(key).then(() => super.put(key, envelope, null));
  }
}
describeStorageBackendConformance('bad', { create: () => new Overwriting() });
