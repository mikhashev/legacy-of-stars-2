/-! Who can hear Earth, and how long light takes to the planets: the rules, and the values the
game is tested against.

Whole numbers only, no Mathlib: `lean --run spec/SignalSpec.lean > spec/signal_table.csv`. -/
namespace SignalSpec

/-! ## Earth's radio leakage -/

/-- The year strong broadcasting began. -/
def start : Nat := 1935
/-- Light-years our leaked radio has travelled by `year`. -/
def front (year : Nat) : Nat := year - start

/-- Nobody hears us before our radio has had time to get there. -/
theorem nobody_hears_before_light (d year : Nat) (hd : 0 < d) (heard : d ≤ front year) :
    start + d ≤ year := by
  simp only [front, start] at *; omega
/-- The front moves one light-year a year and no faster. -/
theorem front_moves_at_light_speed (year n : Nat) : front (year + n) ≤ front year + n := by
  simp only [front]; omega

/-! ## Weaker with distance

Inside ten light-years a listener hears us at full strength; beyond, the strength is
`100 / d²`. Written as `100 / faint d`. -/

def faint (d : Nat) : Nat := max 100 (d * d)

/-- Farther is never louder. -/
theorem farther_is_never_louder (a b : Nat) (h : a ≤ b) : faint a ≤ faint b := by
  have := Nat.mul_le_mul h h
  simp only [faint]; omega
/-- Beyond ten light-years, twice as far is exactly four times as faint. -/
theorem twice_as_far_four_times_fainter (d : Nat) (h : 10 ≤ d) : faint (2 * d) = 4 * faint d := by
  have h1 := Nat.mul_le_mul h h
  have h2 : 2 * d * (2 * d) = 4 * (d * d) := by rw [Nat.mul_mul_mul_comm]
  simp only [faint, h2]; omega

/-! ## Going quiet

`emitted y` is how loud Earth is in year `y`. Distances are whole light-years, or any unit light
crosses in one unit of time. -/

/-- What a listener at distance `d` hears in year `y` is what was sent in year `y - d`. -/
def received (emitted : Int → Nat) (d y : Int) : Nat := emitted (y - d)

/-- Going quiet takes `d` years to be noticed: two histories that agree before year `s` are the
same from distance `d` until year `s + d`. -/
theorem silence_takes_d_years (e₁ e₂ : Int → Nat) (s d : Int)
    (same_past : ∀ y, y < s → e₁ y = e₂ y) :
    ∀ y, y < s + d → received e₁ d y = received e₂ d y := by
  intro y hy
  exact same_past (y - d) (by omega)
/-- And no longer: an Earth quiet since year `s` is heard so from year `s + d` on. -/
theorem silence_is_heard_after_d_years (e : Int → Nat) (q : Nat) (s d : Int)
    (quiet : ∀ y, s ≤ y → e y = q) : ∀ y, s + d ≤ y → received e d y = q := by
  intro y hy
  exact quiet (y - d) (by omega)
/-- In generations, for a distance of `c` hundredths of a light-year: `g` generations after the
change it has been heard exactly when `g` is at least the light-time rounded up. -/
theorem change_heard_by_its_generation (c g : Nat) : c ≤ 2500 * g ↔ (c + 2499) / 2500 ≤ g := by
  omega

/-! ## Light inside the Solar System -/

/-- Speed of light, metres per second: exact, it defines the metre. -/
def c : Nat := 299792458
/-- Milliseconds light needs for `metres`, rounded up. -/
def lightMs (metres : Nat) : Nat := (1000 * metres + c - 1) / c

/-- Never sooner than light. -/
theorem light_ms_not_before_light (m : Nat) : 1000 * m ≤ c * lightMs m := by
  simp only [lightMs, c]; omega
/-- And not padded: one millisecond less would be faster than light. -/
theorem light_ms_tight (m : Nat) (h : 0 < m) : c * (lightMs m - 1) < 1000 * m := by
  simp only [lightMs, c]; omega

end SignalSpec

open SignalSpec in
/-- `front`: light-years by year. `faint`: 100 / strength by light-years. `light_ms`:
milliseconds by millions of kilometres, out past the farthest Pluto. -/
def main : IO Unit := do
  IO.println "rule,at,value"
  for y in (List.range 400).map (· * 25 + 1) do IO.println s!"front,{y},{front y}"
  for y in (List.range 400).map (· + 1900) do IO.println s!"front,{y},{front y}"
  for d in (List.range 300).map (· + 1) do IO.println s!"faint,{d},{faint d}"
  for m in (List.range 800).map (· * 10 + 10) do IO.println s!"light_ms,{m},{lightMs (m * 10 ^ 9)}"
