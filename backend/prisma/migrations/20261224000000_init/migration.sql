-- CreateEnum
CREATE TYPE "Role" AS ENUM ('OWNER', 'CASHIER');

-- CreateEnum
CREATE TYPE "Unit" AS ENUM ('KG', 'EACH', 'PACK', 'BOTTLE');

-- CreateEnum
CREATE TYPE "ChickenRole" AS ENUM ('WHOLE', 'PART');

-- CreateEnum
CREATE TYPE "MovementType" AS ENUM ('GRN', 'GRN_CANCEL', 'SALE', 'CANCEL', 'WASTAGE', 'RECONCILE', 'ADJUST');

-- CreateEnum
CREATE TYPE "DayStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "BillKind" AS ENUM ('SALE', 'OPENING');

-- CreateEnum
CREATE TYPE "BillStatus" AS ENUM ('HELD', 'PAID', 'CANCELLED', 'DISCARDED');

-- CreateEnum
CREATE TYPE "BillMethod" AS ENUM ('CASH', 'CARD', 'CREDIT');

-- CreateEnum
CREATE TYPE "CreditStatus" AS ENUM ('UNPAID', 'PARTIAL', 'PAID');

-- CreateEnum
CREATE TYPE "CustomerPayMethod" AS ENUM ('CASH', 'CARD', 'BANK');

-- CreateEnum
CREATE TYPE "SupplierPayMethod" AS ENUM ('CASH', 'BANK', 'CHEQUE');

-- CreateEnum
CREATE TYPE "EntryStatus" AS ENUM ('ACTIVE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PoStatus" AS ENUM ('DRAFT', 'SENT', 'PART_RECEIVED', 'RECEIVED');

-- CreateEnum
CREATE TYPE "SupplierBillKind" AS ENUM ('GRN', 'OPENING');

-- CreateEnum
CREATE TYPE "SupplierBillStatus" AS ENUM ('UNPAID', 'PARTIAL', 'PAID', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CashDirection" AS ENUM ('IN', 'OUT');

-- CreateEnum
CREATE TYPE "CashReason" AS ENUM ('CHANGE', 'ICE', 'TRANSPORT', 'PAYMENT_CANCELLED', 'OTHER');

-- CreateTable
CREATE TABLE "User" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "pin_hash" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "permissions" TEXT[],
    "discount_limit_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "failed_pins" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefreshToken" (
    "id" SERIAL NOT NULL,
    "token_hash" TEXT NOT NULL,
    "user_id" INTEGER NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RefreshToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "shop_name" TEXT NOT NULL,
    "address" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "receipt_footer" TEXT NOT NULL DEFAULT '',
    "print_after_sale" BOOLEAN NOT NULL DEFAULT true,
    "open_drawer_after_cash" BOOLEAN NOT NULL DEFAULT true,
    "whole_chicken_item_id" INTEGER,
    "normal_loss_pct" DECIMAL(5,2) NOT NULL DEFAULT 10,
    "loss_warn_points" DECIMAL(5,2) NOT NULL DEFAULT 3,
    "loss_pin_points" DECIMAL(5,2) NOT NULL DEFAULT 5,
    "cash_diff_limit" DECIMAL(12,2) NOT NULL DEFAULT 50,
    "backup_dir" TEXT NOT NULL DEFAULT '',
    "last_backup_at" TIMESTAMPTZ(3),
    "last_backup_error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Category" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Item" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "category_id" INTEGER NOT NULL,
    "unit" "Unit" NOT NULL,
    "sell_price" DECIMAL(12,2) NOT NULL,
    "cost_price" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "barcode" TEXT,
    "low_stock_level" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "chicken_role" "ChickenRole",
    "track_expiry" BOOLEAN NOT NULL DEFAULT false,
    "photo_path" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "stock_qty" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockMovement" (
    "id" SERIAL NOT NULL,
    "item_id" INTEGER NOT NULL,
    "qty" DECIMAL(12,3) NOT NULL,
    "type" "MovementType" NOT NULL,
    "reason" TEXT,
    "ref_type" TEXT,
    "ref_id" INTEGER,
    "unit_cost" DECIMAL(12,2),
    "day_id" INTEGER,
    "user_id" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Batch" (
    "id" SERIAL NOT NULL,
    "item_id" INTEGER NOT NULL,
    "grn_line_id" INTEGER,
    "expiry_date" DATE NOT NULL,
    "qty_in" DECIMAL(12,3) NOT NULL,
    "qty_left" DECIMAL(12,3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Batch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Day" (
    "id" SERIAL NOT NULL,
    "business_date" DATE NOT NULL,
    "status" "DayStatus" NOT NULL DEFAULT 'OPEN',
    "opening_cash" DECIMAL(12,2) NOT NULL,
    "opened_by" INTEGER NOT NULL,
    "closed_by" INTEGER,
    "closed_at" TIMESTAMPTZ(3),
    "expected_cash" DECIMAL(12,2),
    "counted_cash" DECIMAL(12,2),
    "first_counted_cash" DECIMAL(12,2),
    "denominations" JSONB,
    "difference" DECIMAL(12,2),
    "difference_reason" TEXT,
    "cash_left" DECIMAL(12,2),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Day_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Customer" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL DEFAULT '',
    "credit_limit" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "credit_days" INTEGER NOT NULL DEFAULT 30,
    "can_buy_on_credit" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Bill" (
    "id" SERIAL NOT NULL,
    "kind" "BillKind" NOT NULL DEFAULT 'SALE',
    "bill_no" INTEGER,
    "day_id" INTEGER,
    "status" "BillStatus" NOT NULL,
    "customer_id" INTEGER,
    "subtotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "discount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "rounding" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "method" "BillMethod",
    "cash_received" DECIMAL(12,2),
    "change_given" DECIMAL(12,2),
    "paid_now" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "credit_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "credit_paid" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "credit_status" "CreditStatus",
    "owed_from" DATE,
    "due_date" DATE,
    "note" TEXT,
    "created_by" INTEGER NOT NULL,
    "paid_at" TIMESTAMPTZ(3),
    "cancelled_by" INTEGER,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancel_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Bill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillLine" (
    "id" SERIAL NOT NULL,
    "bill_id" INTEGER NOT NULL,
    "item_id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "qty" DECIMAL(12,3) NOT NULL,
    "unit_price" DECIMAL(12,2) NOT NULL,
    "original_price" DECIMAL(12,2),
    "line_total" DECIMAL(12,2) NOT NULL,
    "cost_at_sale" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerPayment" (
    "id" SERIAL NOT NULL,
    "payment_no" SERIAL NOT NULL,
    "customer_id" INTEGER NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "method" "CustomerPayMethod" NOT NULL,
    "into_drawer" BOOLEAN NOT NULL DEFAULT false,
    "day_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "status" "EntryStatus" NOT NULL DEFAULT 'ACTIVE',
    "cancelled_by" INTEGER,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancel_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerPaymentAlloc" (
    "id" SERIAL NOT NULL,
    "payment_id" INTEGER NOT NULL,
    "bill_id" INTEGER NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerPaymentAlloc_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Supplier" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL DEFAULT '',
    "credit_days" INTEGER NOT NULL DEFAULT 30,
    "supplies" TEXT NOT NULL DEFAULT '',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseOrder" (
    "id" SERIAL NOT NULL,
    "po_no" SERIAL NOT NULL,
    "supplier_id" INTEGER NOT NULL,
    "status" "PoStatus" NOT NULL DEFAULT 'DRAFT',
    "user_id" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurchaseOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PoLine" (
    "id" SERIAL NOT NULL,
    "po_id" INTEGER NOT NULL,
    "item_id" INTEGER NOT NULL,
    "qty" DECIMAL(12,3) NOT NULL,
    "expected_cost" DECIMAL(12,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PoLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Grn" (
    "id" SERIAL NOT NULL,
    "grn_no" SERIAL NOT NULL,
    "supplier_id" INTEGER NOT NULL,
    "po_id" INTEGER,
    "invoice_no" TEXT NOT NULL DEFAULT '',
    "received_date" DATE NOT NULL,
    "day_id" INTEGER NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "user_id" INTEGER NOT NULL,
    "status" "EntryStatus" NOT NULL DEFAULT 'ACTIVE',
    "cancelled_by" INTEGER,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancel_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Grn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GrnLine" (
    "id" SERIAL NOT NULL,
    "grn_id" INTEGER NOT NULL,
    "item_id" INTEGER NOT NULL,
    "qty" DECIMAL(12,3) NOT NULL,
    "unit_cost" DECIMAL(12,2) NOT NULL,
    "expiry_date" DATE,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GrnLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierBill" (
    "id" SERIAL NOT NULL,
    "kind" "SupplierBillKind" NOT NULL DEFAULT 'GRN',
    "grn_id" INTEGER,
    "supplier_id" INTEGER NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "paid_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "owed_from" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "note" TEXT,
    "status" "SupplierBillStatus" NOT NULL DEFAULT 'UNPAID',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierBill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierPayment" (
    "id" SERIAL NOT NULL,
    "payment_no" SERIAL NOT NULL,
    "supplier_id" INTEGER NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "method" "SupplierPayMethod" NOT NULL,
    "cheque_no" TEXT,
    "cheque_date" DATE,
    "from_drawer" BOOLEAN NOT NULL DEFAULT false,
    "day_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "status" "EntryStatus" NOT NULL DEFAULT 'ACTIVE',
    "cancelled_by" INTEGER,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancel_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierPaymentAlloc" (
    "id" SERIAL NOT NULL,
    "payment_id" INTEGER NOT NULL,
    "bill_id" INTEGER NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierPaymentAlloc_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CashMove" (
    "id" SERIAL NOT NULL,
    "day_id" INTEGER NOT NULL,
    "direction" "CashDirection" NOT NULL,
    "reason" "CashReason" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "user_id" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CashMove_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Reconcile" (
    "id" SERIAL NOT NULL,
    "day_id" INTEGER NOT NULL,
    "whole_used" DECIMAL(12,3) NOT NULL,
    "parts_made" DECIMAL(12,3) NOT NULL,
    "loss_kg" DECIMAL(12,3) NOT NULL,
    "loss_pct" DECIMAL(7,2),
    "loss_value" DECIMAL(12,2) NOT NULL,
    "user_id" INTEGER NOT NULL,
    "override_by" INTEGER,
    "override_reason" TEXT,
    "replaced_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Reconcile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReconcileLine" (
    "id" SERIAL NOT NULL,
    "reconcile_id" INTEGER NOT NULL,
    "item_id" INTEGER NOT NULL,
    "system_qty" DECIMAL(12,3) NOT NULL,
    "weighed_qty" DECIMAL(12,3) NOT NULL,
    "diff" DECIMAL(12,3) NOT NULL,
    "cost_before" DECIMAL(12,2) NOT NULL,
    "cost_per_kg" DECIMAL(12,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReconcileLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActivityLog" (
    "id" SERIAL NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "user_id" INTEGER NOT NULL,
    "action" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "details" JSONB,
    "allowed_by" INTEGER,

    CONSTRAINT "ActivityLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RefreshToken_token_hash_key" ON "RefreshToken"("token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "Category_name_key" ON "Category"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Item_barcode_key" ON "Item"("barcode");

-- CreateIndex
CREATE INDEX "StockMovement_item_id_created_at_idx" ON "StockMovement"("item_id", "created_at");

-- CreateIndex
CREATE INDEX "StockMovement_day_id_idx" ON "StockMovement"("day_id");

-- CreateIndex
CREATE INDEX "StockMovement_ref_type_ref_id_idx" ON "StockMovement"("ref_type", "ref_id");

-- CreateIndex
CREATE INDEX "Batch_item_id_expiry_date_idx" ON "Batch"("item_id", "expiry_date");

-- CreateIndex
CREATE INDEX "Day_business_date_idx" ON "Day"("business_date");

-- CreateIndex
CREATE UNIQUE INDEX "Bill_bill_no_key" ON "Bill"("bill_no");

-- CreateIndex
CREATE INDEX "Bill_day_id_status_idx" ON "Bill"("day_id", "status");

-- CreateIndex
CREATE INDEX "Bill_customer_id_credit_status_idx" ON "Bill"("customer_id", "credit_status");

-- CreateIndex
CREATE INDEX "BillLine_bill_id_idx" ON "BillLine"("bill_id");

-- CreateIndex
CREATE INDEX "BillLine_item_id_idx" ON "BillLine"("item_id");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerPayment_payment_no_key" ON "CustomerPayment"("payment_no");

-- CreateIndex
CREATE INDEX "CustomerPayment_customer_id_idx" ON "CustomerPayment"("customer_id");

-- CreateIndex
CREATE INDEX "CustomerPayment_day_id_idx" ON "CustomerPayment"("day_id");

-- CreateIndex
CREATE INDEX "CustomerPaymentAlloc_payment_id_idx" ON "CustomerPaymentAlloc"("payment_id");

-- CreateIndex
CREATE INDEX "CustomerPaymentAlloc_bill_id_idx" ON "CustomerPaymentAlloc"("bill_id");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrder_po_no_key" ON "PurchaseOrder"("po_no");

-- CreateIndex
CREATE INDEX "PoLine_po_id_idx" ON "PoLine"("po_id");

-- CreateIndex
CREATE UNIQUE INDEX "Grn_grn_no_key" ON "Grn"("grn_no");

-- CreateIndex
CREATE INDEX "Grn_supplier_id_idx" ON "Grn"("supplier_id");

-- CreateIndex
CREATE INDEX "Grn_day_id_idx" ON "Grn"("day_id");

-- CreateIndex
CREATE INDEX "GrnLine_grn_id_idx" ON "GrnLine"("grn_id");

-- CreateIndex
CREATE INDEX "GrnLine_item_id_idx" ON "GrnLine"("item_id");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierBill_grn_id_key" ON "SupplierBill"("grn_id");

-- CreateIndex
CREATE INDEX "SupplierBill_supplier_id_status_idx" ON "SupplierBill"("supplier_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierPayment_payment_no_key" ON "SupplierPayment"("payment_no");

-- CreateIndex
CREATE INDEX "SupplierPayment_supplier_id_idx" ON "SupplierPayment"("supplier_id");

-- CreateIndex
CREATE INDEX "SupplierPayment_day_id_idx" ON "SupplierPayment"("day_id");

-- CreateIndex
CREATE INDEX "SupplierPaymentAlloc_payment_id_idx" ON "SupplierPaymentAlloc"("payment_id");

-- CreateIndex
CREATE INDEX "SupplierPaymentAlloc_bill_id_idx" ON "SupplierPaymentAlloc"("bill_id");

-- CreateIndex
CREATE INDEX "CashMove_day_id_idx" ON "CashMove"("day_id");

-- CreateIndex
CREATE INDEX "ReconcileLine_reconcile_id_idx" ON "ReconcileLine"("reconcile_id");

-- CreateIndex
CREATE INDEX "ActivityLog_at_idx" ON "ActivityLog"("at");

-- AddForeignKey
ALTER TABLE "RefreshToken" ADD CONSTRAINT "RefreshToken_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Settings" ADD CONSTRAINT "Settings_whole_chicken_item_id_fkey" FOREIGN KEY ("whole_chicken_item_id") REFERENCES "Item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Item" ADD CONSTRAINT "Item_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_day_id_fkey" FOREIGN KEY ("day_id") REFERENCES "Day"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Batch" ADD CONSTRAINT "Batch_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Batch" ADD CONSTRAINT "Batch_grn_line_id_fkey" FOREIGN KEY ("grn_line_id") REFERENCES "GrnLine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Day" ADD CONSTRAINT "Day_opened_by_fkey" FOREIGN KEY ("opened_by") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Day" ADD CONSTRAINT "Day_closed_by_fkey" FOREIGN KEY ("closed_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_day_id_fkey" FOREIGN KEY ("day_id") REFERENCES "Day"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_cancelled_by_fkey" FOREIGN KEY ("cancelled_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillLine" ADD CONSTRAINT "BillLine_bill_id_fkey" FOREIGN KEY ("bill_id") REFERENCES "Bill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillLine" ADD CONSTRAINT "BillLine_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerPayment" ADD CONSTRAINT "CustomerPayment_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerPayment" ADD CONSTRAINT "CustomerPayment_day_id_fkey" FOREIGN KEY ("day_id") REFERENCES "Day"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerPayment" ADD CONSTRAINT "CustomerPayment_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerPayment" ADD CONSTRAINT "CustomerPayment_cancelled_by_fkey" FOREIGN KEY ("cancelled_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerPaymentAlloc" ADD CONSTRAINT "CustomerPaymentAlloc_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "CustomerPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerPaymentAlloc" ADD CONSTRAINT "CustomerPaymentAlloc_bill_id_fkey" FOREIGN KEY ("bill_id") REFERENCES "Bill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PoLine" ADD CONSTRAINT "PoLine_po_id_fkey" FOREIGN KEY ("po_id") REFERENCES "PurchaseOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PoLine" ADD CONSTRAINT "PoLine_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Grn" ADD CONSTRAINT "Grn_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Grn" ADD CONSTRAINT "Grn_po_id_fkey" FOREIGN KEY ("po_id") REFERENCES "PurchaseOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Grn" ADD CONSTRAINT "Grn_day_id_fkey" FOREIGN KEY ("day_id") REFERENCES "Day"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Grn" ADD CONSTRAINT "Grn_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Grn" ADD CONSTRAINT "Grn_cancelled_by_fkey" FOREIGN KEY ("cancelled_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GrnLine" ADD CONSTRAINT "GrnLine_grn_id_fkey" FOREIGN KEY ("grn_id") REFERENCES "Grn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GrnLine" ADD CONSTRAINT "GrnLine_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierBill" ADD CONSTRAINT "SupplierBill_grn_id_fkey" FOREIGN KEY ("grn_id") REFERENCES "Grn"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierBill" ADD CONSTRAINT "SupplierBill_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPayment" ADD CONSTRAINT "SupplierPayment_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPayment" ADD CONSTRAINT "SupplierPayment_day_id_fkey" FOREIGN KEY ("day_id") REFERENCES "Day"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPayment" ADD CONSTRAINT "SupplierPayment_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPayment" ADD CONSTRAINT "SupplierPayment_cancelled_by_fkey" FOREIGN KEY ("cancelled_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPaymentAlloc" ADD CONSTRAINT "SupplierPaymentAlloc_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "SupplierPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPaymentAlloc" ADD CONSTRAINT "SupplierPaymentAlloc_bill_id_fkey" FOREIGN KEY ("bill_id") REFERENCES "SupplierBill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashMove" ADD CONSTRAINT "CashMove_day_id_fkey" FOREIGN KEY ("day_id") REFERENCES "Day"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashMove" ADD CONSTRAINT "CashMove_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reconcile" ADD CONSTRAINT "Reconcile_day_id_fkey" FOREIGN KEY ("day_id") REFERENCES "Day"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reconcile" ADD CONSTRAINT "Reconcile_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reconcile" ADD CONSTRAINT "Reconcile_override_by_fkey" FOREIGN KEY ("override_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReconcileLine" ADD CONSTRAINT "ReconcileLine_reconcile_id_fkey" FOREIGN KEY ("reconcile_id") REFERENCES "Reconcile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReconcileLine" ADD CONSTRAINT "ReconcileLine_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityLog" ADD CONSTRAINT "ActivityLog_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityLog" ADD CONSTRAINT "ActivityLog_allowed_by_fkey" FOREIGN KEY ("allowed_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Rules Prisma cannot express in the schema file.
CREATE UNIQUE INDEX "Day_one_open" ON "Day" ("status") WHERE "status" = 'OPEN';
CREATE UNIQUE INDEX "Item_one_whole_chicken" ON "Item" ("chicken_role") WHERE "chicken_role" = 'WHOLE' AND "is_active";
CREATE UNIQUE INDEX "Reconcile_one_current_per_day" ON "Reconcile" ("day_id") WHERE "replaced_at" IS NULL;
ALTER TABLE "Settings" ADD CONSTRAINT "Settings_single_row" CHECK ("id" = 1);
CREATE SEQUENCE "bill_no_seq";
