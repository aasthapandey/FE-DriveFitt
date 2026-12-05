const smallNumbers = [
  "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
  "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen",
];
const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function numberInWords(value: number): string {
  if (value < 20) return smallNumbers[value];
  if (value < 100) return [tens[Math.floor(value / 10)], smallNumbers[value % 10]].filter(Boolean).join("-");
  const [size, label] = value >= 10_000_000 ? [10_000_000, "Crore"] as const
    : value >= 100_000 ? [100_000, "Lakh"] as const
      : value >= 1_000 ? [1_000, "Thousand"] as const
        : [100, "Hundred"] as const;
  return [numberInWords(Math.floor(value / size)), label, numberInWords(value % size)].filter(Boolean).join(" ");
}

export function receiptAmountInWords(amountPaise: number) {
  const rupees = Math.floor(amountPaise / 100);
  const paise = amountPaise % 100;
  const rupeesInWords = `${numberInWords(rupees) || "Zero"} ${rupees === 1 ? "Rupee" : "Rupees"}`;
  const paiseInWords = paise ? ` and ${numberInWords(paise)} ${paise === 1 ? "Paisa" : "Paise"}` : "";
  return `${rupeesInWords}${paiseInWords} Only`;
}
