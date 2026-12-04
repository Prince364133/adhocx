-- Corporate staff may raise support tickets without a linked employee.
ALTER TABLE "corporate_support_tickets" ALTER COLUMN "employee_id" DROP NOT NULL;
