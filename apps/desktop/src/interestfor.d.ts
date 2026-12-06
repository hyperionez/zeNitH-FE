import "react";

declare module "react" {
  interface HTMLAttributes<T> {
    interestfor?: (T extends EventTarget ? string : never) | undefined;
  }
}
