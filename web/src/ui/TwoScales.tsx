/**
 * «Вглубь и вширь»: the two scales as two rows of divisions, a word or a figure over each
 * (Mike #207 chose this of three). The words say all the divisions do, so those are hidden
 * from a screen reader.
 *
 * i18n-keys: scales.deep.*, scales.planet.*
 */
import { formatNumber, t } from "../i18n/index";
import { RUNGS, TYPES, type Standing } from "./scalesModel";
import { Rich } from "./text";

function Row({ k, value, of, reached }: { k: string; value: string; of: number; reached: number }) {
  return (
    <div class="scale-row">
      <dt>
        <Rich k={k} />
      </dt>
      <dd>{value}</dd>
      <dd class="scale-ticks" aria-hidden="true">
        {Array.from({ length: of }, (_, index) => {
          const filled = Math.min(1, Math.max(0, reached - index));
          return <i key={index} data-filled={filled > 0 ? "yes" : undefined} style={{ "--p": `${Math.round(filled * 100)}%` }} />;
        })}
      </dd>
    </div>
  );
}

export function TwoScales({ standing, whose }: { standing: Standing; whose: "ours" | "theirs" }) {
  const { rung, next, type, planet } = standing;
  return (
    <dl class="scales" data-whose={whose} data-testid={`scales-${whose}`}>
      <Row k="scales.deep" value={t(`scales.deep.${rung}${next ? "_next" : ""}`)} of={RUNGS} reached={rung + (next ? 0.3 : 0)} />
      <Row
        k="scales.wide"
        value={t(`scales.planet.${planet.than}`, { type: formatNumber(type / 100), times: formatNumber(planet.times, { grouping: true }) })}
        of={TYPES}
        reached={type / 100}
      />
    </dl>
  );
}
