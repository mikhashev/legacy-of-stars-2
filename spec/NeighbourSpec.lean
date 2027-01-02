/-! How many neighbours there can be, and what a talk with them takes: the rules, and the values
the game is tested against.

Whole numbers only, no Mathlib: `lean --run spec/NeighbourSpec.lean > spec/neighbour_table.csv`. -/
namespace NeighbourSpec

/-! ## The living are the births of a year times a lifetime

Every year the same company is born: `lives` holds the years each of its members will last, so
`lives.length` is the births of a year and `lives.sum` is that times the mean lifetime. Lifetimes
may differ as they like. Nothing else is assumed. -/

/-- Of one company, those still alive `age` years after they were born. -/
def aliveAt (lives : List Nat) (age : Nat) : Nat := (lives.map fun l => if age < l then 1 else 0).sum
/-- Everybody alive now among those born in the last `years` years. -/
def living (lives : List Nat) : Nat → Nat
  | 0 => 0
  | years + 1 => living lives years + aliveAt lives years

theorem living_nil (years : Nat) : living [] years = 0 := by
  induction years with
  | zero => rfl
  | succ n ih => simp [living, aliveAt, ih]
theorem living_cons (l : Nat) (rest : List Nat) (years : Nat) :
    living (l :: rest) years = min l years + living rest years := by
  induction years with
  | zero => simp [living]
  | succ n ih =>
    simp only [living, ih, aliveAt, List.map_cons, List.sum_cons]
    split <;> omega

/-- The living are the births of a year times the mean lifetime, once births have gone on for
longer than anybody lasts. -/
theorem living_is_births_times_lifetime (lives : List Nat) (years : Nat)
    (long_enough : ∀ l ∈ lives, l ≤ years) : living lives years = lives.sum := by
  induction lives with
  | nil => exact living_nil years
  | cons l rest ih =>
    have h1 := long_enough l (by simp)
    have h2 := ih fun x hx => long_enough x (by simp [hx])
    rw [living_cons, h2, List.sum_cons]; omega
/-- The same when all last equally long. -/
theorem living_when_all_last_alike (births lifetime : Nat) :
    living (List.replicate births lifetime) lifetime = births * lifetime := by
  rw [living_is_births_times_lifetime _ _ (by intro l hl; simp at hl; omega)]
  simp
/-- So many neighbours need long lives or frequent births: nobody can have them without paying
in one of the two. -/
theorem many_need_long_lives_or_births (births lifetime n : Nat)
    (h : n ≤ living (List.replicate births lifetime) lifetime) : n ≤ births * lifetime := by
  rw [living_when_all_last_alike] at h; exact h

/-! ## At least so many births

This one needs no steady births and no lifetime at all: `born y` is how many were born `y` years
ago, `alive y` how many of them are left. -/

def total (f : Nat → Nat) : Nat → Nat
  | 0 => 0
  | years + 1 => total f years + f years

/-- The living younger than `years` cannot outnumber the births of these years. -/
theorem young_are_at_most_the_births (born alive : Nat → Nat) (h : ∀ y, alive y ≤ born y)
    (years : Nat) : total alive years ≤ total born years := by
  induction years with
  | zero => exact Nat.le_refl 0
  | succ n ih => have := h n; simp only [total]; omega

/-! ## A talk takes two crossings

A letter leaves in year `sent` for a star `d` light-years away. `theirs` and `ours` are the last
years of the two civilizations. -/

/-- They read it and answer, and we are there to read the answer. -/
def talk (sent d theirs ours : Nat) : Prop := sent + d ≤ theirs ∧ sent + d + d ≤ ours

/-- They have to last one crossing after the letter leaves, and we have to last two. -/
theorem a_talk_needs_one_crossing_of_them_and_two_of_us (sent d t u : Nat) :
    talk sent d (sent + t) (sent + u) ↔ d ≤ t ∧ 2 * d ≤ u := by
  simp only [talk]; omega
/-- Nearer is never harder. -/
theorem nearer_is_never_harder (sent a b theirs ours : Nat) (h : a ≤ b)
    (far : talk sent b theirs ours) : talk sent a theirs ours := by
  simp only [talk] at *; omega

/-! ## The values -/

/-- Thousandths of a living neighbour when one civilization is born every `every` years. -/
def neighbours (every lifetime : Nat) : Nat := 1000 * lifetime / every
/-- A lifetime twice as long gives at least twice as many. -/
theorem twice_the_lifetime_twice_the_neighbours (every l : Nat) :
    2 * neighbours every l ≤ neighbours every (2 * l) := by
  have := Nat.mul_div_le_mul_div_assoc 2 (1000 * l) every
  have h : 2 * (1000 * l) = 1000 * (2 * l) := by omega
  simp only [neighbours]; rw [← h]; exact this

end NeighbourSpec

open NeighbourSpec in
/-- `neighbours`: thousandths of a neighbour by mean lifetime in years, one birth every 330,000
years within the catalogue. `they_need`, `we_need`: years the two have to last after the letter
leaves, by light-years. -/
def main : IO Unit := do
  IO.println "rule,at,value"
  for l in (List.range 100).map (· * 100000 + 100000) do
    IO.println s!"neighbours,{l},{neighbours 330000 l}"
  for d in (List.range 200).map (· + 1) do
    IO.println s!"they_need,{d},{d}"
    IO.println s!"we_need,{d},{2 * d}"
