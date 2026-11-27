# Domain financial precision policy

Markets use the canonical uppercase `BASE-QUOTE` form. Each asset code must
contain 2–12 uppercase ASCII letters or digits, and the base and quote codes
must differ. For example, `BTC-USD` is valid; lowercase, whitespace, extra
separators, and identical base and quote codes are rejected.

Prices and quantities are decimal strings with a fixed scale of eight
fractional digits for this challenge. Parsing rejects signs, exponent
notation, zero or negative values, non-string input, and more than eight
fractional digits or more than 30 significant integer digits. This matches
PostgreSQL `NUMERIC(38,8)`. The value object stores `decimal × 10^8` as a `bigint`;
there is no rounding. Formatting emits a canonical decimal string with
trailing fractional zeros removed. `Price.key` is the integer unit string,
so equivalent price text has the same map key. JSON serialization uses the
canonical decimal string because JSON cannot represent `bigint` directly.

This fixed scale is a challenge-level policy. A future market configuration
can define per-market scales if required.
