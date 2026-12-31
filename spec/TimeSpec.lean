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
/-- Generations an ark needs at 0.12c: three light-years each. -/
def ark (c : Nat) : Nat := ceilDiv c 300

theorem reply_not_before_light (c : Nat) : 2 * c ≤ lightGen * roundTrip c := by
  simp only [roundTrip, ceilDiv, lightGen]; omega
theorem signal_not_before_light (c : Nat) : c ≤ lightGen * oneWay c := by
  simp only [oneWay, ceilDiv, lightGen]; omega
/-- A fleet never lands before the light of its own launch. -/
theorem fleet_not_before_launch_light (c : Nat) : roundTrip c ≤ fleet c := by
  simp only [roundTrip, fleet, ceilDiv, lightGen]; omega
theorem ark_not_before_light (c : Nat) : c ≤ lightGen * ark c := by
  simp only [ark, ceilDiv, lightGen]; omega

def row (c : Nat) : List Nat := [roundTrip c, oneWay c, fleet c, ark c]

end TimeSpec

open TimeSpec in
/-- One line per distance at which any answer changes; it holds until the next line. -/
def main : IO Unit := do
  IO.println "from_centi_ly,round_trip,one_way,fleet,ark"
  let mut last : List Nat := []
  for c in (List.range 180001).drop 100 do
    if row c != last then
      last := row c
      IO.println (",".intercalate ((c :: last).map toString))
