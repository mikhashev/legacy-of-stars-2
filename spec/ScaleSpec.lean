/-! How small a civilization can build, and what that costs: the two laws under Barrow's scale,
Sagan's number for Kardashev's, and the values the game is tested against.

Whole numbers only, no Mathlib: `lean --run spec/ScaleSpec.lean > spec/scale_table.csv`. -/
namespace ScaleSpec

/-! ## One quantum of light

Light of a shorter wave comes in dearer pieces: `E = h c / size`. A beam shows little that is
finer than its wave, so this is what looking deeper costs, one quantum at a time. Sizes are whole
numbers of 10⁻³⁶ m, in which the Planck length is about 16; energies are whole numbers of 10⁻³⁰ J.

A particle with mass can have the same wavelength with less energy of motion, which is how an
electron microscope sees atoms cheaply. Its whole energy, rest mass included, is never below this. -/

/-- Planck's constant in units of 10⁻⁴² J·s: exact, it defines the kilogram. -/
def h : Nat := 662607015
/-- Speed of light, metres per second: exact, it defines the metre. -/
def c : Nat := 299792458
/-- A metre, in the unit of sizes. -/
def metre : Nat := 10 ^ 36
/-- Energy of one quantum of light as long as `size`, rounded down. -/
def quantum (size : Nat) : Nat := h * c * 10 ^ 24 / size

/-- A smaller size never takes a cheaper quantum. -/
theorem smaller_takes_no_less (a b : Nat) (real : 0 < a) (smaller : a ≤ b) : quantum b ≤ quantum a :=
  Nat.div_le_div_left smaller real
/-- Half the size takes twice the energy, to within the one unit lost in rounding. -/
theorem half_the_size_twice_the_energy (size : Nat) :
    2 * quantum (2 * size) ≤ quantum size ∧ quantum size ≤ 2 * quantum (2 * size) + 1 := by
  simp only [quantum]
  rw [Nat.mul_comm 2 size, ← Nat.div_div_eq_div_mul]
  omega
/-- Rounded down: what is printed is never more than the quantum carries. -/
theorem quantum_is_not_overstated (size : Nat) : quantum size * size ≤ h * c * 10 ^ 24 :=
  Nat.div_mul_le_self ..
/-- And not cut short: one unit more would be more than it carries. -/
theorem quantum_is_tight (size : Nat) (real : 0 < size) : h * c * 10 ^ 24 < (quantum size + 1) * size := by
  have := Nat.lt_mul_div_succ (h * c * 10 ^ 24) real
  rwa [Nat.mul_comm size] at this

/-! ## Barrow's rungs

A table, not a law: what a civilization handles, and about how small that is. The names are
Barrow's (Impossibility, 1998, pp. 133-135, as quoted by others). He gives no lengths: the sizes are
round figures of ours, close to those of Gurses 2026 (arXiv:2609.35237). All that is
proved is that the table stands in order and what follows from the law above. -/

def rungs : List (String × Nat) := [
  ("I-minus", metre),               -- things of our own size
  ("II-minus", metre / 10 ^ 8),     -- genes
  ("III-minus", metre / 10 ^ 9),    -- molecules and their bonds
  ("IV-minus", metre / 10 ^ 10),    -- single atoms
  ("V-minus", metre / 10 ^ 15),     -- the nucleus
  ("VI-minus", metre / 10 ^ 18),    -- quarks and leptons
  ("Omega-minus", 16)]              -- space and time: the Planck length
def sizes : List Nat := rungs.map (·.2)
/-- How many rungs one has come down who works at `size`: the rungs no smaller than it. -/
def rung (size : Nat) : Nat := (sizes.filter (size ≤ ·)).length

/-- Each rung is smaller than the one before. -/
theorem each_rung_is_smaller : sizes.Pairwise (· > ·) := by decide
/-- So each takes a dearer quantum than the one before. -/
theorem each_rung_takes_a_dearer_quantum : (sizes.map quantum).Pairwise (· < ·) := by decide
/-- Working smaller never leaves one fewer rungs down. -/
theorem smaller_is_never_a_higher_rung (a b : Nat) (smaller : a ≤ b) : rung b ≤ rung a := by
  simp only [rung]
  generalize sizes = list
  induction list with
  | nil => simp
  | cons x rest ih =>
    simp only [List.filter_cons]
    by_cases hb : b ≤ x
    · have ha : a ≤ x := by omega
      simp [hb, ha, ih]
    · by_cases ha : a ≤ x <;> simp [hb, ha] <;> omega
/-- A rung is reached at its size and not one unit above it. -/
theorem a_rung_begins_at_its_size :
    sizes.map rung = [1, 2, 3, 4, 5, 6, 7] ∧ sizes.map (rung <| · + 1) = [0, 1, 2, 3, 4, 5, 6] := by
  decide

/-! ## Kardashev's types, by Sagan's rule

A convention, not a law: Sagan put a number on Kardashev's types, `K = (log₁₀ P − 6) / 10` for a
power of `P` watts. So every tenth of a type is ten times the power, and Type I is 10¹⁶ W. -/

/-- Watts of the type `tenths / 10`. -/
def typePower (tenths : Nat) : Nat := 10 ^ (tenths + 6)
/-- How many digits a whole number has. -/
def digits (n : Nat) : Nat := if n < 10 then 1 else digits (n / 10) + 1
decreasing_by omega
/-- The type of a civilization of so many watts, in hundredths, rounded down; none below zero. -/
def kardashev (watts : Nat) : Nat := digits (watts ^ 10) - 61

theorem digits_at_least_one (n : Nat) : 1 ≤ digits n := by
  rw [digits]; split <;> omega
/-- A number lies between the two powers of ten its digits name. -/
theorem digits_between_powers (n : Nat) (real : 0 < n) : 10 ^ (digits n - 1) ≤ n ∧ n < 10 ^ digits n := by
  induction n using Nat.strongRecOn with
  | _ n ih =>
    rw [digits]
    split
    · rename_i small; exact ⟨real, small⟩
    · have before := ih (n / 10) (by omega) (by omega)
      obtain ⟨d, hd⟩ : ∃ d, digits (n / 10) = d + 1 :=
        ⟨digits (n / 10) - 1, by have := digits_at_least_one (n / 10); omega⟩
      simp only [hd, Nat.add_sub_cancel, Nat.pow_succ] at before ⊢
      omega
/-- And between no others. -/
theorem digits_of (d n : Nat) (low : 10 ^ d ≤ n) (high : n < 10 ^ (d + 1)) : digits n = d + 1 := by
  have real : 0 < n := Nat.lt_of_lt_of_le (Nat.pow_pos (by decide)) low
  have ⟨least, most⟩ := digits_between_powers n real
  have h1 : d < digits n := (Nat.pow_lt_pow_iff_right (by decide : 1 < 10)).mp (Nat.lt_of_le_of_lt low most)
  have h2 : digits n - 1 < d + 1 := (Nat.pow_lt_pow_iff_right (by decide : 1 < 10)).mp (Nat.lt_of_le_of_lt least high)
  omega
theorem more_is_never_fewer_digits (a b : Nat) (more : a ≤ b) : digits a ≤ digits b := by
  by_cases nothing : a = 0
  · have one : digits 0 = 1 := by rw [digits]; rfl
    rw [nothing, one]; exact digits_at_least_one b
  · have ⟨least, _⟩ := digits_between_powers a (by omega)
    have ⟨_, most⟩ := digits_between_powers b (by omega)
    have := (Nat.pow_lt_pow_iff_right (by decide : 1 < 10)).mp (Nat.lt_of_le_of_lt (Nat.le_trans least more) most)
    omega

/-- Rounded down: `k / 100 ≤ (log₁₀ P − 6) / 10 < (k + 1) / 100`, said in whole numbers. Nobody
is given a hundredth of a type not yet reached, and nobody is kept one short. -/
theorem type_is_not_overstated (watts : Nat) (megawatt : 10 ^ 6 ≤ watts) :
    10 ^ (kardashev watts + 60) ≤ watts ^ 10 ∧ watts ^ 10 < 10 ^ (kardashev watts + 61) := by
  have big : 10 ^ 60 ≤ watts ^ 10 := by
    have := Nat.pow_le_pow_left megawatt 10
    rwa [← Nat.pow_mul] at this
  have ⟨least, most⟩ := digits_between_powers (watts ^ 10) (Nat.lt_of_lt_of_le (by decide) big)
  have long : 60 < digits (watts ^ 10) :=
    (Nat.pow_lt_pow_iff_right (by decide : 1 < 10)).mp (Nat.lt_of_le_of_lt big most)
  have e1 : kardashev watts + 60 = digits (watts ^ 10) - 1 := by simp only [kardashev]; omega
  have e2 : kardashev watts + 61 = digits (watts ^ 10) := by simp only [kardashev]; omega
  rw [e1, e2]; exact ⟨least, most⟩
/-- The powers of Sagan's rule get back their own types. -/
theorem a_tenth_of_a_type_is_ten_times_the_power (tenths : Nat) : kardashev (typePower tenths) = 10 * tenths := by
  have e : typePower tenths ^ 10 = 10 ^ (10 * tenths + 60) := by
    simp only [typePower]; rw [← Nat.pow_mul]; congr 1; omega
  simp only [kardashev, e]
  rw [digits_of (10 * tenths + 60) _ (Nat.le_refl _) (Nat.pow_lt_pow_right (by decide) (by omega))]
  omega
/-- More power is never a lower type. -/
theorem more_power_is_never_a_lower_type (a b : Nat) (more : a ≤ b) : kardashev a ≤ kardashev b := by
  have := more_is_never_fewer_digits _ _ (Nat.pow_le_pow_left more 10)
  simp only [kardashev]; omega
/-- Twenty million million watts are type 0.73. That mankind uses about so much is a measurement,
and no business of this file. -/
theorem twenty_million_million_watts_are_type_0_73 : kardashev (2 * 10 ^ 13) = 73 := by
  simp only [kardashev]
  rw [digits_of 133 _ (by decide) (by decide)]

/-! ## The two scales are independent

Kardashev counts the power a civilization commands, Barrow the size it can work at. What is proved
here is about light, not about civilizations: a beam of `rate` quanta a second has the power of
`rate` quanta, and the rate is free. -/

/-- A watt, in units of 10⁻³⁰ W. -/
def watt : Nat := 10 ^ 30
/-- Power of a beam of `rate` quanta a second as long as `size`. -/
def beam (size rate : Nat) : Nat := rate * quantum size

/-- A beam of any power can be made of quanta of any size, to within one quantum: neither scale
fixes the other. -/
theorem any_power_at_any_size (size power : Nat) (seen : 0 < quantum size) :
    ∃ rate, beam size rate ≤ power ∧ power < beam size (rate + 1) :=
  ⟨power / quantum size, Nat.div_mul_le_self .., by
    simp only [beam]; rw [Nat.mul_comm]; exact Nat.lt_mul_div_succ _ seen⟩
/-- A million billion quanta a second, each fine enough for a single atom, are a beam of under
two watts. A Type I civilization commands 10¹⁶ W: five million billion times as much. -/
theorem atoms_are_seen_at_two_watts :
    beam (metre / 10 ^ 10) (10 ^ 15) < 2 * watt ∧ 2 * (5 * 10 ^ 15) = typePower 10 := by decide
/-- And all the power of Type I can be waves a metre long, which show nothing smaller than we are. -/
theorem type_one_can_be_all_metre_waves :
    ∃ rate, beam metre rate ≤ typePower 10 * watt ∧ typePower 10 * watt < beam metre (rate + 1) :=
  any_power_at_any_size metre _ (by decide)

/-! ## The heat of thinking

Landauer: to forget one bit at the temperature `T` gives off at least `k T ln 2` of heat. So
whoever computes has to shed heat, and the colder the computer, the less. Temperatures are whole
thousandths of a kelvin; heat is in the unit of energy above. -/

/-- Boltzmann's constant in units of 10⁻²⁹ J/K: exact, it defines the kelvin. -/
def k : Nat := 1380649
/-- Millionths: a number just below the natural logarithm of two, 0.693147 18... -/
def ln2 : Nat := 693147
/-- Least heat of forgetting `bits` bits at `milliK`, rounded down. -/
def heat (bits milliK : Nat) : Nat := bits * milliK * k * ln2 / 10 ^ 8

/-- More bits never give off less heat. -/
theorem heat_grows_with_bits (a b milliK : Nat) (more : a ≤ b) : heat a milliK ≤ heat b milliK :=
  Nat.div_le_div_right (Nat.mul_le_mul_right _ (Nat.mul_le_mul_right _ (Nat.mul_le_mul_right _ more)))
/-- A warmer computer never gives off less. -/
theorem heat_grows_with_temperature (bits cold warm : Nat) (warmer : cold ≤ warm) :
    heat bits cold ≤ heat bits warm :=
  Nat.div_le_div_right (Nat.mul_le_mul_right _ (Nat.mul_le_mul_right _ (Nat.mul_le_mul_left _ warmer)))
/-- Twice the bits give off at least twice the heat. -/
theorem twice_the_bits_twice_the_heat (bits milliK : Nat) : 2 * heat bits milliK ≤ heat (2 * bits) milliK := by
  have := Nat.mul_div_le_mul_div_assoc 2 (bits * milliK * k * ln2) (10 ^ 8)
  have e : 2 * (bits * milliK * k * ln2) = 2 * bits * milliK * k * ln2 := by simp only [Nat.mul_assoc]
  simp only [heat]; rw [← e]; exact this
/-- Rounded down, with `ln2` below the logarithm: what is printed is never more than the law asks. -/
theorem heat_is_not_overstated (bits milliK : Nat) : heat bits milliK * 10 ^ 8 ≤ bits * milliK * k * ln2 :=
  Nat.div_mul_le_self ..
/-- And cut short by less than one unit, apart from what `ln2` is short of the logarithm. -/
theorem heat_is_tight (bits milliK : Nat) : bits * milliK * k * ln2 < (heat bits milliK + 1) * 10 ^ 8 := by
  have := Nat.lt_mul_div_succ (bits * milliK * k * ln2) (by decide : 0 < 10 ^ 8)
  rwa [Nat.mul_comm (10 ^ 8)] at this

/-! That `ln2` is below the logarithm of two, and the next millionth above it, is said with the
series of the exponential, `1 + x (1 + x/2 (1 + x/3 (...)))`: the logarithm of two is the number
whose exponential is two, and the exponential only grows. Lean checks the two sums. That the
first is above the exponential (for `x ≤ 1` the terms after the twelfth add up to less than
twice the thirteenth) and the second below it (every term is positive) is analysis from a
textbook, not proved in this file. -/

/-- One bracket of the series: `1 + x / n * rest`, for `x` in millionths and `rest` a fraction. -/
def bracket (x n : Nat) (rest : Nat × Nat) : Nat × Nat := (10 ^ 6 * n * rest.2 + x * rest.1, 10 ^ 6 * n * rest.2)
/-- Twelve brackets around `rest`. -/
def series (x : Nat) (rest : Nat × Nat) : Nat × Nat := (List.range 12).foldr (bracket x <| · + 1) rest

/-- The exponential of `ln2` stays below two, even with two for the whole last bracket, which stands
for all the terms left out. -/
theorem exponential_of_ln2_is_below_two : (series ln2 (2, 1)).1 < 2 * (series ln2 (2, 1)).2 := by decide
/-- One millionth more and it is above two, even with nothing for the terms left out. -/
theorem one_millionth_more_is_above_two : 2 * (series (ln2 + 1) (1, 1)).2 < (series (ln2 + 1) (1, 1)).1 := by
  decide

/-- With all the power of Type I, 10³⁷ bits a second cannot be forgotten at room temperature,
300 K: the law asks for more heat than that. At 3 K it asks for
less: about a thirty-fifth of that power, far more room than `heat` loses by rounding down. -/
theorem cold_thinks_more_on_the_same_power :
    typePower 10 * watt < heat (10 ^ 37) 300000 ∧ heat (10 ^ 37) 3000 < typePower 10 * watt := by decide

end ScaleSpec

open ScaleSpec in
/-- `rung_size`: size by the number of the rung. `quantum`: energy by size. `rung`: rungs come
down by size. `type_power`: watts by tenths of a type. `kardashev`: hundredths of a type by
watts. `heat`: least heat by bits (`a`) and thousandths of a kelvin (`b`). Sizes are in 10⁻³⁶ m,
energies in 10⁻³⁰ J. -/
def main : IO Unit := do
  IO.println "rule,a,b,value"
  let spread := fun (leading : List Nat) (powers : Nat) =>
    (List.range powers).flatMap fun e => leading.map (· * 10 ^ e)
  for (n, size) in (List.range sizes.length).zip sizes do IO.println s!"rung_size,{n + 1},0,{size}"
  for size in spread [1, 2, 3, 5, 7, 16, 97, 123457] 46 do IO.println s!"quantum,{size},0,{quantum size}"
  for size in sizes.flatMap (fun s => [s - 1, s, s + 1]) ++ [1, 10 ^ 40] do
    if 0 < size then IO.println s!"rung,{size},0,{rung size}"
  for t in List.range 41 do IO.println s!"type_power,{t},0,{typePower t}"
  -- both sides of every hundredth that ends in zero: 10^0.1, 10^0.2, ... to eight digits
  for watts in spread [1, 2, 5, 9, 12589254, 12589255, 15848931, 15848932, 19952623, 19952624,
      25118864, 25118865, 31622776, 31622777, 39810717, 39810718, 50118723, 50118724, 63095734,
      63095735, 79432823, 79432824] 41 do
    IO.println s!"kardashev,{watts},0,{kardashev watts}"
  for bits in spread [1, 7] 43 do
    for milliK in [1, 37, 2725, 300000, 5772000, 10 ^ 10 + 1] do
      IO.println s!"heat,{bits},{milliK},{heat bits milliK}"
