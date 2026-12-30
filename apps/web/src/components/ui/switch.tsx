"use client"

import * as SwitchPrimitive from "@radix-ui/react-switch"

import { feedback, focusRing } from "./presentation"
import { cn } from "@/lib/utils"

function Switch({
  className,
  size = "default",
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root> & {
  size?: "sm" | "default"
}) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      className={cn(
        "peer group/switch relative inline-flex shrink-0 items-center rounded-full border-2 border-transparent after:absolute after:-inset-x-2 after:-inset-y-2",
        "aria-invalid:border-destructive data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 data-[size=default]:h-5 data-[size=default]:w-9 data-[size=sm]:h-4 data-[size=sm]:w-7",
        "data-[state=checked]:bg-primary data-[state=unchecked]:bg-input ring-1 ring-inset data-[state=checked]:ring-primary data-[state=unchecked]:ring-muted-foreground hover:ring-highlight-foreground",
        feedback, focusRing,
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block rounded-full bg-primary-foreground shadow ring-1 data-[state=unchecked]:ring-muted-foreground data-[state=checked]:ring-primary motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-out group-data-[size=default]/switch:size-4 group-data-[size=sm]/switch:size-3 data-[state=checked]:translate-x-full rtl:data-[state=checked]:-translate-x-full"
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
