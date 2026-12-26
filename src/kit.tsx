import * as React from "react"

import { SegmentedControl } from "@/components/app/segmented-control"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

/** Bouton rond des pas à pas. */
export function Round({ className, ...props }: React.ComponentProps<typeof Button>) {
  return (
    <Button
      variant="secondary"
      size="icon"
      className={cn("size-16 rounded-full bg-accent-strong hover:bg-accent-strong/80 [&_svg:not([class*='size-'])]:size-7", className)}
      {...props}
    />
  )
}

export function Choices({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (value: string) => void }) {
  return (
    <SegmentedControl
      fullWidth
      label={label}
      value={value}
      onValueChange={onChange}
      options={options.map(([v, text]) => ({ value: v, label: text }))}
      className="rounded-2xl border-0 [&_button]:min-h-12 [&_button]:rounded-xl [&_button]:px-2 [&_button]:text-[17px] [&_button>span[aria-hidden]]:border-0 [&_button>span[aria-hidden]]:bg-accent-strong"
    />
  )
}

/** Grand bouton plein : un seul par écran. */
export function Primary({ className, ...props }: React.ComponentProps<typeof Button>) {
  return <Button className={cn("h-16 w-full rounded-2xl text-xl font-semibold", className)} {...props} />
}

export function Quiet({ className, ...props }: React.ComponentProps<typeof Button>) {
  return <Button variant="ghost" className={cn("h-12 rounded-xl px-3 text-[17px]", className)} {...props} />
}

/** Colonne centrée d'un écran, à la largeur d'un téléphone même sur ordinateur. */
export function Screen({ className, children, ...props }: React.ComponentProps<"main">) {
  return (
    <main className={cn("zone-sure mx-auto flex min-h-dvh w-full max-w-md flex-col", className)} {...props}>
      {children}
    </main>
  )
}
