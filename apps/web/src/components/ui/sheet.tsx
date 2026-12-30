"use client"

import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { cva, type VariantProps } from "class-variance-authority"

import { fadeOverlay, slidePanel } from "./presentation"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { useT } from "@/hooks/use-t"
import { XIcon } from "lucide-react"

const Sheet = DialogPrimitive.Root
const SheetTrigger = DialogPrimitive.Trigger
const SheetPortal = DialogPrimitive.Portal
const SheetClose = DialogPrimitive.Close

// forwardRef is required: Radix DialogPortal clones every child (including the
// overlay) with a ref, so a plain function component here triggers React's
// "Function components cannot be given refs" warning on every sheet open.
const SheetOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(function SheetOverlay({ className, ...props }, ref) {
  return (
    <DialogPrimitive.Overlay
      ref={ref}
      data-slot="sheet-overlay"
      className={cn(
        "fixed inset-0 isolate z-50 bg-surface-dark/40",
        fadeOverlay,
        className
      )}
      {...props}
    />
  )
})

const sheetContentVariants = cva(
  [slidePanel, "fixed z-50 flex flex-col bg-background text-foreground shadow-xl ring-1 ring-foreground/25 outline-none"],
  {
    variants: {
      side: {
        top: "inset-x-0 top-0 max-h-[85vh] rounded-b-xl border-b motion-safe:data-[state=open]:slide-in-from-top-full motion-safe:data-[state=closed]:slide-out-to-top-full",
        bottom:
          "inset-x-0 bottom-0 max-h-[85vh] rounded-t-xl border-t motion-safe:data-[state=open]:slide-in-from-bottom-full motion-safe:data-[state=closed]:slide-out-to-bottom-full",
        left: "inset-y-0 left-0 h-full w-3/4 border-r motion-safe:data-[state=open]:slide-in-from-left-full motion-safe:data-[state=closed]:slide-out-to-left-full sm:max-w-sm",
        right:
          "inset-y-0 right-0 h-full w-3/4 border-l motion-safe:data-[state=open]:slide-in-from-right-full motion-safe:data-[state=closed]:slide-out-to-right-full sm:max-w-sm",
      },
    },
    defaultVariants: {
      side: "right",
    },
  }
)

function SheetContent({
  className,
  children,
  side = "right",
  showCloseButton = true,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> &
  VariantProps<typeof sheetContentVariants> & {
    showCloseButton?: boolean
  }) {
  const t = useT()
  return (
    <SheetPortal>
      <SheetOverlay />
      <DialogPrimitive.Content
        data-slot="sheet-content"
        aria-describedby={undefined}
        className={cn(sheetContentVariants({ side }), className)}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="sheet-close"
            aria-label={t('action.close')}
            className="absolute top-2 end-2"
            asChild
          >
            <Button variant="ghost" size="icon" className="h-7 w-7">
              <XIcon className="h-4 w-4" />
              <span className="sr-only">{t('action.close')}</span>
            </Button>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </SheetPortal>
  )
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-header"
      className={cn("flex flex-col gap-2", className)}
      {...props}
    />
  )
}

function SheetFooter({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn(
        "-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/50 p-4 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    />
  )
}

function SheetTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="sheet-title"
      className={cn("font-heading text-base leading-none font-medium", className)}
      {...props}
    />
  )
}

function SheetDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="sheet-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetOverlay,
  SheetPortal,
  SheetTitle,
  SheetTrigger,
}
