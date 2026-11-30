"use client";

import { DropdownMenu } from "radix-ui";
import type { CSSProperties, ReactNode } from "react";
import { Icon } from "./Icon";

export function ActionMenu({
  label,
  triggerClassName,
  contentStyle,
  children,
}: {
  label: string;
  triggerClassName: string;
  contentStyle?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger className={triggerClassName} aria-label={label} title={label}>
        <Icon name="more" size={19} />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="action-menu"
          style={contentStyle}
          align="end"
          sideOffset={8}
          collisionPadding={12}
          onCloseAutoFocus={(event) => {
            if (document.activeElement?.closest("dialog:modal")) event.preventDefault();
          }}
        >
          {children}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
