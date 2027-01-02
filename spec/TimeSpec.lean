/-! Time rules of Legacy of Stars 2, and the answer table the engine is tested against.

Distances are whole hundredths of a light-year; a generation is 25 years, so light covers 2500
of them. No Mathlib: `lean --run spec/TimeSpec.lean > spec/time_table.csv` is the whole build. -/
namespace TimeSpec

def lightGen : Nat := 2500
def ceilDiv (a b : Nat) : Nat := (a + b - 1) / b

/-- Generations until a reply can arrive: light out and back. -/
def roundTrip (c : Nat) : Nat := max 1 (ceilDiv (2 * c) lightGen)
/-- Generations until our signal arrives. -/
def oneWay (c : Nat) : Nat := max 1 (ceilDiv c lightGen)
/-- Generations until a fleet answering our message arrives: light out, 0.1c back. -/
def fleet (c : Nat) : Nat := max 2 (ceilDiv (11 * c) lightGen)
/-- Generations an ark needs at 0.05c: one and a quarter light-years each. -/
def ark (c : Nat) : Nat := ceilDiv c 125
/-- Generations a light-sail probe needs at 0.175c, from its launch: 4.375 light-years each. -/
def sailProbe (c : Nat) : Nat := max 1 (ceilDiv (2 * c) 875)
/-- Generations a fusion-driven strike needs at 0.12c, from its launch. -/
def fusionStrike (c : Nat) : Nat := max 1 (ceilDiv c 300)
/-- Generations a fleet needs at 0.1c, from its launch: two and a half light-years each. -/
def slowFleet (c : Nat) : Nat := max 1 (ceilDiv c 250)
/-- Whole years from a launch at a star to Earth seeing its light: the light-time, rounded up. -/
def launchSeenYears (c : Nat) : Nat := ceilDiv c 100
/-- Whole years from our transmission to the landing of a fleet launched on reading it. -/
def allClearYears (c : Nat) : Nat := 25 * fleet c

theorem reply_not_before_light (c : Nat) : 2 * c ≤ lightGen * roundTrip c := by
  simp only [roundTrip, ceilDiv, lightGen]; omega
theorem signal_not_before_light (c : Nat) : c ≤ lightGen * oneWay c := by
  simp only [oneWay, ceilDiv, lightGen]; omega
/-- A fleet never lands before the light of its own launch. -/
theorem fleet_not_before_launch_light (c : Nat) : roundTrip c ≤ fleet c := by
  simp only [roundTrip, fleet, ceilDiv, lightGen]; omega
theorem ark_not_before_light (c : Nat) : c ≤ lightGen * ark c := by
  simp only [ark, ceilDiv, lightGen]; omega
theorem ark_not_before_its_speed (c : Nat) : c ≤ 125 * ark c := by
  simp only [ark, ceilDiv]; omega
theorem launch_light_not_before_light (c : Nat) : c ≤ 100 * launchSeenYears c := by
  simp only [launchSeenYears, ceilDiv]; omega
/-- The all-clear is never earlier than light out plus a fleet at a tenth of light speed back. -/
theorem all_clear_not_before_fleet (c : Nat) : 11 * c ≤ 100 * allClearYears c := by
  simp only [allClearYears, fleet, ceilDiv, lightGen]; omega
/-- The launch light of a fleet answering a message is seen before the all-clear, even when the
    way out and the way back are each rounded up to a whole year. -/
theorem launch_seen_before_all_clear (c : Nat) : 2 * launchSeenYears c ≤ allClearYears c := by
  simp only [launchSeenYears, allClearYears, fleet, ceilDiv, lightGen]; omega
/-- A launch provoked by our leakage: its light, dated in whole years, is here by the generation
    in which the engine shows the fleet (one light-time in generations after the launch). -/
theorem launch_seen_by_its_generation (c : Nat) : launchSeenYears c ≤ 25 * oneWay c := by
  simp only [launchSeenYears, oneWay, ceilDiv, lightGen]; omega
/-- A launch answering a message: its light is back two light-times after we transmit, and that
    year, rounded up once, is no later than the generation in which a reply could arrive. -/
theorem reply_launch_seen_by_its_generation (c : Nat) : ceilDiv (2 * c) 100 ≤ 25 * roundTrip c := by
  simp only [roundTrip, ceilDiv, lightGen]; omega

/-- Generations from a light-sail probe's launch to its report: the way there, then light back. -/
def probeReport (c : Nat) : Nat := sailProbe c + oneWay c

def row (c : Nat) : List Nat :=
  [roundTrip c, oneWay c, fleet c, ark c, launchSeenYears c, allClearYears c,
   sailProbe c, fusionStrike c, slowFleet c, probeReport c]

/-- No craft beats its own stated speed: in `g` generations it covers at most `g` steps. -/
theorem sail_not_before_its_speed (c : Nat) : 2 * c ≤ 875 * sailProbe c := by
  simp only [sailProbe, ceilDiv]; omega
theorem fusion_not_before_its_speed (c : Nat) : c ≤ 300 * fusionStrike c := by
  simp only [fusionStrike, ceilDiv]; omega
theorem slow_fleet_not_before_its_speed (c : Nat) : c ≤ 250 * slowFleet c := by
  simp only [slowFleet, ceilDiv]; omega
/-- And none lands before the light of its own launch. -/
theorem sail_not_before_launch_light (c : Nat) : oneWay c ≤ sailProbe c := by
  simp only [oneWay, sailProbe, ceilDiv, lightGen]; omega
theorem fusion_not_before_launch_light (c : Nat) : oneWay c ≤ fusionStrike c := by
  simp only [oneWay, fusionStrike, ceilDiv, lightGen]; omega
theorem slow_fleet_not_before_launch_light (c : Nat) : oneWay c ≤ slowFleet c := by
  simp only [oneWay, slowFleet, ceilDiv, lightGen]; omega
/-- A probe's report is never here before light could have gone there and come back. -/
theorem probe_report_not_before_light (c : Nat) : 2 * c ≤ lightGen * probeReport c := by
  simp only [probeReport, sailProbe, oneWay, ceilDiv, lightGen]; omega
/-- Nor before the probe, at its stated speed, and then the light have covered the way. -/
theorem probe_report_not_before_probe_and_light (c : Nat) :
    c ≤ lightGen * (probeReport c - sailProbe c) ∧ 2 * c ≤ 875 * sailProbe c := by
  simp only [probeReport, sailProbe, oneWay, ceilDiv, lightGen]; omega

/-! An offer of peace. We transmit at year 0; they read it at year `c` and call their fleet back.
The order overtakes the fleet `x` from their star, at year `c + x`, and the light of the turn
has `c - x` left to go. Times are in hundredths of a year, so light covers one unit in one. -/

/-- Wherever the order overtakes the fleet, Earth sees it turn two light-times after the offer. -/
theorem turn_seen_with_the_answer (c x : Int) : (c + x) + (c - x) = 2 * c := by omega
/-- A fleet that set out at year `s` at 0.1c, 0.12c or 0.175c is overtaken before Earth exactly
    when, by the year the turn could be seen, it has not yet crossed the whole distance. `x` is
    where the order meets it. -/
theorem turned_only_if_answer_precedes_landing (c s x : Int) :
    (10 * x = c + x - s → (x ≤ c ↔ 10 * (2 * c - s) ≤ 100 * c)) ∧
    (100 * x = 12 * (c + x - s) → (x ≤ c ↔ 12 * (2 * c - s) ≤ 100 * c)) ∧
    (1000 * x = 175 * (c + x - s) → (x ≤ c ↔ 175 * (2 * c - s) ≤ 1000 * c)) := by
  omega

end TimeSpec

open TimeSpec in
/-- One line per distance at which any answer changes; it holds until the next line. -/
def main : IO Unit := do
  IO.println "from_centi_ly,round_trip,one_way,fleet,ark,launch_seen,all_clear,sail,fusion,slow_fleet,probe_report"
  let mut last : List Nat := []
  for c in (List.range 180001).drop 100 do
    if row c != last then
      last := row c
      IO.println (",".intercalate ((c :: last).map toString))
