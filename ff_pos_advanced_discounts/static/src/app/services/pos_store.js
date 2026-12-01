import { patch } from "@web/core/utils/patch";
import { _t } from "@web/core/l10n/translation";
import { NumberPopup } from "@point_of_sale/app/components/popups/number_popup/number_popup";
import { SelectionPopup } from "@point_of_sale/app/components/popups/selection_popup/selection_popup";
import { AlertDialog } from "@web/core/confirmation_dialog/confirmation_dialog";
import { makeAwaitable } from "@point_of_sale/app/utils/make_awaitable_dialog";
import { PosStore } from "@point_of_sale/app/services/pos_store";

const types = [
    { name: "fixed", symbol: "" },
    { name: "percent", symbol: "%" },
];

patch(PosStore.prototype, {
    async openAdvancedDiscountScope(line, order = this.getOrder()) {
        const choices = [{
            id: "order",
            label: _t("Discount on the whole order"),
            isSelected: false,
            item: "order",
        }];
        if (line && !line.isDiscountLine && !line.isServiceFeeLine()) {
            choices.unshift({
                id: "line",
                label: _t("Discount on selected item"),
                isSelected: false,
                item: "line",
            });
        }
        const target = await makeAwaitable(this.dialog, SelectionPopup, {
            title: _t("Choose discount scope"),
            list: choices,
        });
        if (target === "line") {
            return this.openAdvancedLineDiscountDialog(line);
        }
        if (target === "order") {
            return this.openAdvancedOrderDiscountDialog(order);
        }
    },

    openAdvancedOrderDiscountDialog(order = this.getOrder()) {
        const startingType = order.ff_order_discount_type === "fixed" ? "fixed" : "percent";
        const startingValue = order.ff_order_discount_value || this.config.discount_pc || 0;
        this.dialog.add(NumberPopup, {
            title: _t("Order discount"),
            startingValue,
            startingType,
            types: [
                { name: "fixed", symbol: this.currency.symbol },
                { name: "percent", symbol: "%" },
            ],
            getPayload: (num, type) => {
                const value = this.parseValidFloat(num.toString());
                this.applyDiscount(value, type, order);
            },
            formatDisplayedValue: (value, type) =>
                type === "fixed"
                    ? this.formatCurrency(this.parseValidFloat(String(value ?? "")))
                    : `${value} %`,
        });
    },

    _ffValidateOrderDiscount(value, type, order) {
        const parsed = Number(value);
        if (!Number.isFinite(parsed) || parsed < 0) {
            return _t("Discount values must be zero or greater.");
        }
        if (type === "percent" && parsed > (this.config.ff_discount_max_percentage ?? 100)) {
            return _t("The discount exceeds the configured percentage limit.");
        }
        if (type === "fixed") {
            const lines = this._ffGetDiscountableOrderLines(order);
            const priceData = order.getPriceWithOptions({ lines });
            const eligible = Math.abs(priceData.taxDetails.base_amount_currency || 0);
            if (parsed > eligible + this.currency.rounding / 2) {
                return _t("A fixed order discount cannot exceed the eligible untaxed order total.");
            }
            if (this.config.ff_discount_max_amount && parsed > this.config.ff_discount_max_amount) {
                return _t("The discount exceeds the configured amount limit.");
            }
        }
        return false;
    },

    _ffGetDiscountableOrderLines(order) {
        return order.getOrderlines().filter((line) => {
            const isPreviouslyAppliedGlobalDiscount =
                line.isDiscountLine ||
                ["fixed", "percent"].includes(line.extra_tax_data?.discount_type);
            return !isPreviouslyAppliedGlobalDiscount && line.isGlobalDiscountApplicable();
        });
    },

    applyAdvancedLineDiscount(line, value, type) {
        const result = line.setAdvancedDiscount(value, type);
        if (result !== true) {
            this.dialog.add(AlertDialog, result);
        }
        return result;
    },

    openAdvancedLineDiscountDialog(line) {
        const startingType = line.ff_discount_type === "fixed" ? "fixed" : "percent";
        const startingValue = line.ff_discount_value || 0;
        this.dialog.add(NumberPopup, {
            title: _t("Line discount"),
            startingValue,
            startingType,
            types: types.map((item) => ({ ...item, symbol: item.name === "fixed" ? this.currency.symbol : "%" })),
            getPayload: (num, type) => {
                const value = this.parseValidFloat(num.toString());
                this.applyAdvancedLineDiscount(line, value, type);
            },
            formatDisplayedValue: (value, type) =>
                type === "fixed"
                    ? this.formatCurrency(this.parseValidFloat(String(value ?? "")))
                    : `${value} %`,
        });
    },

    async applyDiscount(value, type = "percent", order = this.getOrder()) {
        if (!order?.config?.ff_advanced_discount_enabled) {
            return super.applyDiscount(...arguments);
        }
        // Let Odoo show its native configuration error before validating totals:
        // without this reference, existing discount lines cannot be identified
        // by the core isGlobalDiscountApplicable() helper alone.
        if (this.config.discount_product_id === undefined) {
            return super.applyDiscount(...arguments);
        }
        const error = this._ffValidateOrderDiscount(value, type, order);
        if (error) {
            this.dialog.add(AlertDialog, { title: _t("Invalid discount"), body: error });
            return false;
        }
        // Odoo's native fixed global discount amount is tax-included. This
        // module exposes the fixed amount as the untaxed reduction, so convert
        // it to the equivalent included amount before delegating to core.
        let coreValue = value;
        if (type === "fixed") {
            const lines = this._ffGetDiscountableOrderLines(order);
            const taxDetails = order.getPriceWithOptions({ lines }).taxDetails;
            const eligibleNet = Math.abs(taxDetails.base_amount_currency || 0);
            const eligibleGross = Math.abs(taxDetails.total_amount_no_rounding || 0);
            coreValue = eligibleNet
                ? this.currency.round((value * eligibleGross) / eligibleNet)
                : 0;
        }
        const result = await super.applyDiscount(coreValue, type, order);
        order.ff_order_discount_type = value ? type : "none";
        order.ff_order_discount_value = value || 0;
        order.triggerRecomputeAllPrices();
        return result;
    },
});
