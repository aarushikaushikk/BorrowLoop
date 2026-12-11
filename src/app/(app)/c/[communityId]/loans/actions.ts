"use server";

// RED stub: types and signatures only. The behavior arrives in the GREEN step.

/** The result shown by a loan's pickup, return or cancel button. */
export type LoanActionState = { status: "idle" } | { status: "error"; message: string } | { status: "done" };

export async function confirmPickupAction(_previousState: LoanActionState, formData: FormData): Promise<LoanActionState> {
  void formData;
  throw new Error("not implemented");
}

export async function confirmReturnAction(_previousState: LoanActionState, formData: FormData): Promise<LoanActionState> {
  void formData;
  throw new Error("not implemented");
}

export async function cancelLoanAction(_previousState: LoanActionState, formData: FormData): Promise<LoanActionState> {
  void formData;
  throw new Error("not implemented");
}
