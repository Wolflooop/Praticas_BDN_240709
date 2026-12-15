/** Contrato mínimo que el servidor necesita de cada motor. */
export interface Datastore {
  readonly name: 'postgres' | 'mongodb';
  /** Lanza un error si el motor no responde o rechaza las credenciales. */
  ping(): Promise<void>;
  close(): Promise<void>;
}
