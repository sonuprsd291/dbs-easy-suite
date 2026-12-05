"use client";

import { forwardRef } from "react";
import { SelectField as Base } from "@/components/ui/select-field";

/** The plant pack's dropdowns: long lists (9+) get a search box, on phones too */
export const SelectField = forwardRef<HTMLSelectElement, React.ComponentProps<typeof Base>>(function SelectField(props, ref) {
  return <Base ref={ref} search {...props} />;
});
