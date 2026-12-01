## 2026-11-19 — ff_pos_advanced_discounts 20.0.1.0.0

- Inspected `/Users/mohamedgamal/Desktop/odoo20`, `point_of_sale`, `pos_discount`, POS related-model serialization, OWL control areas, account tax helpers, receipt generation and POS tests.
- Chosen design: inherit `pos.order`, `pos.order.line`, `pos.config`, and `res.config.settings`; use Odoo's native `discount` percentage as a derived tax-engine input while preserving the entered fixed/percentage definition in dedicated fields.
- Global discounts delegate to `pos_discount`'s `accountTaxHelpers.prepare_global_discount_lines` flow. No core files or independent tax engine are changed.
- Fixed line values are converted to an equivalent percentage against the no-discount tax-included line total so taxes and payable totals remain aligned.
- Odoo module installation and focused model tests passed on database `ff_adv_clean20`; browser/tour tests and production deployment remain release gates.

## 2026-12-01 — fixed order discount tax basis

- Fixed order discounts are entered as untaxed/net amounts; percentage discounts and fixed line discounts retain their established semantics.
- Convert a fixed net amount to Odoo core's tax-included `pos_discount` input using eligible order net/gross totals. Core continues to allocate by tax group and recompute taxes on the reduced bases.
- Validate fixed order amounts against eligible untaxed value on both POS client and `pos.order`; compute the effective customer-facing reduction from the actual global discount lines.
- Do not persist order discount metadata when Odoo core cannot apply the discount because the POS discount product is unavailable.
- Partial refund propagation now scales the fixed order discount by returned eligible untaxed value.
- Required release checks: Odoo 20 taxed order scenario (e.g. 100 net + 15% VAT, 10 net fixed discount => 90 net + 13.50 VAT), no-discount-product guard, refund and multi-tax allocation; deployment to training and live remains pending.

## 2026-12-01 — fixed line discount tax basis

- Follow-up clarified that fixed amounts are net discount values for both line and whole-order scopes.
- Fixed line discounts now derive Odoo's native percentage from the untaxed line base; validation caps the entered value at that base. The line's effective customer reduction includes the tax decrease, while the entered amount remains untaxed.
- Required release checks: line and order fixed-discount scenarios with 15% VAT, price-included taxes, quantity changes, refunds, and tax-free products.

## 2026-12-01 — exclude existing global discount lines during validation

- The POS validation relied on the loaded discount-product configuration to exclude the existing global discount line. A stale POS configuration could therefore count both the sale line and its negative discount line, see an eligible base of zero, and reject reapplying the same fixed amount.
- Identify persisted core discount lines through their native `isDiscountLine` state and `extra_tax_data.discount_type`; delegate missing-product configuration errors to the standard Odoo flow before amount validation.
