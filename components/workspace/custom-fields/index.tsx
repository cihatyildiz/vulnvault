'use client';

import type { AssessmentType } from '@/db/schema/enums';
import { shapeForActivity, type FindingShape } from '@/lib/validation/custom-fields';
import { CloudFields } from './cloud';
import { CodeReviewFields } from './code-review';
import { ComplianceFields } from './compliance';
import { CustomKvFields } from './custom-kv';
import { GrayboxFields } from './graybox';
import { MobileFields } from './mobile';
import { NetworkFields } from './network';
import { PentestFields } from './pentest';
import { PhysicalFields } from './physical';
import type { RendererProps } from './shared';
import { SocialFields } from './social';
import { ThreatModelFields } from './threat-model';
import { WirelessFields } from './wireless';

/**
 * Registry keyed on the attribute *shape*, not the activity — external and internal
 * network testing share one form. Adding a shape is a compile error here until a
 * renderer is supplied; adding a discipline that reuses an existing shape needs no
 * change at all.
 */
export const FIELD_RENDERERS: Record<FindingShape, (props: RendererProps) => React.ReactNode> = {
  PENTEST: PentestFields,
  GRAYBOX_TEST: GrayboxFields,
  NETWORK: NetworkFields,
  SOCIAL: SocialFields,
  MOBILE: MobileFields,
  WIRELESS: WirelessFields,
  PHYSICAL: PhysicalFields,
  CLOUD: CloudFields,
  THREAT_MODEL: ThreatModelFields,
  SECURE_CODE_REVIEW: CodeReviewFields,
  COMPLIANCE: ComplianceFields,
  CUSTOM: CustomKvFields,
};

export function CustomFieldsForm({
  type,
  value,
  onChange,
}: RendererProps & { type: AssessmentType }) {
  const Renderer = FIELD_RENDERERS[shapeForActivity(type)];
  return (
    <div className="space-y-3">
      <Renderer value={value} onChange={onChange} />
    </div>
  );
}
