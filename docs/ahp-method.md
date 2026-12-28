# AHP method

How NomNominate turns slider positions into a ranked recommendation. This is the spec that [`ahp.ts`](../web/src/lib/ahp.ts) and [its tests](../web/src/lib/ahp.test.ts) follow.

## Scope

The classic Analytic Hierarchy Process (AHP) has several levels, with criteria such as price or distance above the options. NomNominate uses a single level: one goal ("best place for the group to eat") and a flat list of options. Voters compare restaurants directly on overall preference.

## 1. The ballot

Nominations are de-duplicated by a normalized name, then capped at six by default. If there are more, the host confirms the final ballot. For `n` options, each voter makes:

```
comparisons = n * (n - 1) / 2
```

| Options | Comparisons |
|---|---|
| 3 | 3 |
| 4 | 6 |
| 5 | 10 |
| 6 | 15 |
| 7 | 21 |
| 8 | 28 |

The cap keeps voting short enough for hungry people. Six options, or 15 sliders, is the most the app is designed for.

## 2. From sliders to a matrix

Each pair gets one slider on the Saaty scale from 1 to 9:

- The center is 1, which means equally preferred.
- Moving toward an option raises its intensity from 2 to 9. On Saaty's scale, 3 is moderate, 5 is strong, 7 is very strong and 9 is extreme.

Each judgment is stored as one signed number. Its size is the intensity. Its sign says which of the two options is preferred: positive for the one whose ID sorts first, negative for the other.

From those numbers, the app builds an `n × n` reciprocal matrix `M`:

```
M[i][i] = 1
If i is preferred over j at intensity v:
    M[i][j] = v
    M[j][i] = 1 / v
```

## 3. Each voter's priorities

The app uses the normalized geometric mean of each row. It's simple, and it gives the same answer as the principal eigenvector when the judgments are fully consistent.

```
g[i]        = ( Π_j M[i][j] ) ^ (1/n)
priority[i] = g[i] / Σ_k g[k]
```

The priorities add up to 1.

## 4. Each voter's consistency

If you prefer tacos to pizza and pizza to sushi, you should prefer tacos to sushi. The consistency ratio (CR) measures how far a voter strays from that kind of logic.

```
λ_max = average over i of ( (M · priority)[i] / priority[i] )
CI    = (λ_max - n) / (n - 1)
CR    = CI / RI[n]
```

`RI` is Saaty's random index:

| n | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
|---|---|---|---|---|---|---|---|---|
| RI | 0 | 0 | 0.58 | 0.90 | 1.12 | 1.24 | 1.32 | 1.41 |

A CR of 0.10 or less is considered acceptable. Above that, the vote still counts, because throwing people out for inconsistency isn't fun. It just counts for less:

```
w = min(1, 0.10 / CR)
```

| CR | Weight |
|---|---|
| 0.10 or less | 1 |
| 0.20 | 0.5 |
| 0.40 | 0.25 |

With one or two options, CR is undefined, so the voter gets full weight. Voters also see a label as they go. Above 0.20, it says their taste is chaotic.

## 5. The group's score

The app combines the voters' priorities with a weighted geometric mean, then normalizes the result:

```
G[o]     = ( Π_v priority_v[o] ^ w_v ) ^ ( 1 / Σ_v w_v )
score[o] = G[o] / Σ_k G[k]
```

The highest score wins. When every voter is consistent, all the weights are 1 and this becomes a plain geometric mean. A geometric mean also keeps one extreme voter from dominating as much as they would in a simple average.

## 6. Ties

If the top two scores are within `0.000001` of each other, the design breaks the tie in this order:

1. The option with more nominations
2. The option nominated first
3. A coin flip, saved with the result so everyone sees the same winner

The app doesn't do step 2 yet, so it goes from nominations straight to the coin flip. [Issue 36](https://github.com/mikesnowbie/NomNominate/issues/36) tracks it.

## 7. Worked example

One voter compares tacos (T), pizza (P) and sushi (S):

- Tacos over pizza, moderately (3)
- Tacos over sushi, strongly (5)
- Pizza over sushi, moderately (3)

```
        T      P      S
  T [   1      3      5  ]
  P [  1/3     1      3  ]
  S [  1/5    1/3     1  ]
```

Geometric mean of each row:

```
g_T = (1 · 3 · 5)^(1/3)     ≈ 2.466
g_P = (1/3 · 1 · 3)^(1/3)   = 1.000
g_S = (1/5 · 1/3 · 1)^(1/3) ≈ 0.405
total                       ≈ 3.872
```

Priorities:

```
T ≈ 0.637, P ≈ 0.258, S ≈ 0.105
```

Tacos win for this voter. For consistency, λ_max ≈ 3.04, CI ≈ 0.02 and CR ≈ 0.033. That's below 0.10, so the vote gets full weight.

## 8. In the code

The math is a pure TypeScript module with no dependencies. It runs in two places:

- In each voter's browser, to show the consistency label while they vote
- In the host's browser, to calculate the final result

The tests cover the example above, a two-option ballot, an inconsistent voter, and a group where down-weighting changes the scores.
