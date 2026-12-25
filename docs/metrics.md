# Metrics

**Pickup stockout rate** = checks with no bike ÷ checks where the station was fresh, installed and renting.
**Return stockout rate** = checks with no free dock ÷ checks where the station was fresh, installed and returning.

A check is one station in one 15-minute slot. It is a snapshot. The rate is a share of checks, not a share of time, and it says nothing about how long a station stayed empty between two checks.

- An empty denominator gives null, shown as "no data". Never 0%.
- Renting and returning are judged apart. A station that takes bikes back but does not rent counts for returns only, and the other way round.
- `published.mart_station_trend.accepts_returns` says for each reading whether the station took bikes back: true, false, or **null for unknown**. Null means that the station's data was too old. Null is never read as "no".
- Network rates divide summed numerators by summed denominators.
- For each station and period, `expected = missing + quarantined + absent + stale + closed + eligible`. A dbt test enforces this.

## Periods

Slot start in Paris time, start included and end excluded. Commute hours are 07:00–10:00 and 16:00–19:00 on working days. Working days leave out weekends and French public holidays, so 25 December 2026 and 1 January 2027 are not commute days even though both are Fridays.

## Ranking

A station is ranked only with at least 24 usable checks, on at least 3 days, covering at least 70% of the period's expected slots. These limits were chosen before any result was viewed. Ties go to the station with more affected checks, then to the lower station ID.

**Known limitation: newly opened stations.** Every station is measured against all expected slots of the period, also those before it opened. A station that opens *t* days after collection began reaches 70% only after about 2.3 × *t* days of complete captures: one that opens on day 7 needs some 16 more days. Until then its rate, checks and coverage are shown, but it is not ranked. The rule is strict on purpose. A short record from a different season would otherwise compete with a long one. Counting from the first day a station was seen would be a change of method. It needs evidence first: how many stations open during the 14 days, and what the change would do to the order.

No confidence interval is shown. Checks 15 minutes apart are strongly correlated, so a standard binomial interval would claim too much certainty. The number of days affected out of days observed is shown instead, which is also what "repeatedly" means here.

## Coverage

| Figure | Numerator | Denominator |
|---|---|---|
| Combined coverage | Slots with a fresh capture from either collector | All slots due since collection began |
| Cloud coverage | Slots with a usable cloud capture | Slots since the cloud collector started, without those still awaiting their file |
| Laptop coverage | Slots with a usable laptop capture | All slots due since collection began |

Time when the laptop was off is in every denominator it belongs to. The combined figure is the one the 14-day gate uses.

## Worked example

Four stations, morning commute, five slots from 07:00 to 08:00. The 07:15 slot was never captured, and the 07:45 capture was identical to the one before it, so it is frozen. This is `test_hand_calculated_example`.

| Station | 07:00 | 07:15 | 07:30 | 07:45 | 08:00 | Pickup | Return |
|---|---|---|---|---|---|---|---|
| 1 | 0 bikes | missing | 2 bikes | frozen | 0 bikes | 2/3 | 0/3 |
| 2 | 0 docks | missing | null count | null count | 0 docks | 0/2 | 2/2 |
| 3 | not renting | missing | 0 bikes | frozen | not installed | 1/1 | 0/2 |
| 4 | dead sensor | missing | absent | absent | absent | none | none |

Network pickup rate: (2 + 0 + 1) ÷ (3 + 2 + 1) = **50.0%**. The mean of the station rates would be 55.6%, which overweights station 3's single check. Station 4 has no rate at all.
