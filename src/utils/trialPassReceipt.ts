import { generateReceiptVoucher } from "@/utils/invoiceGenerator";
import { receiptAmountInWords } from "@/utils/receiptAmountInWords";

export interface TrialPassReceipt {
  bookingId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  trialDate: string;
  paymentDate: string;
  amountPaise: number;
  orderId: string;
  paymentId: string;
}

export function generateTrialPassReceipt(receipt: TrialPassReceipt) {
  const number = `TP-${receipt.bookingId}`;
  const document = generateReceiptVoucher({
    invoiceNumber: number,
    invoiceDate: receipt.paymentDate,
    customerName: `${receipt.firstName} ${receipt.lastName}`,
    customerEmail: receipt.email,
    customerPhone: receipt.phone,
    subject: "Drive FITT one-day trial pass",
    description: `One-day trial pass at Drive FITT Club\nPreferred trial date: ${receipt.trialDate}`,
    totalAmount: receipt.amountPaise / 100,
    amountInWords: receiptAmountInWords(receipt.amountPaise),
    paymentReference: `Razorpay payment: ${receipt.paymentId} | Order: ${receipt.orderId}`,
  });

  return {
    name: `receipt voucher ${number}.pdf`,
    content: Buffer.from(document.output("arraybuffer")).toString("base64"),
  };
}
