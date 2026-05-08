export type CdpJsonPrimitive = string | number | boolean | null;

export type CdpJsonValue = CdpJsonPrimitive | CdpJsonObject | CdpJsonValue[];

export interface CdpJsonObject {
  readonly [key: string]: CdpJsonValue;
}
