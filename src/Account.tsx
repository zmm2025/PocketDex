import {
  ClerkProvider,
  SignInButton,
  UserButton,
  useAuth,
  useUser,
} from "@clerk/clerk-react";
import { createPortal } from "react-dom";
import { useEffect, useState } from "react";
import { dark } from "@clerk/themes";
import { UserRound } from "lucide-react";
import type { Props } from "./App";
type Change = (session: Props) => void;
function Session({ onChange }: { onChange: Change }) {
  const { userId, getToken, isLoaded } = useAuth();
  const { user } = useUser();
  const [node, mount] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (isLoaded)
      onChange({
        owner: userId || "guest",
        token: userId ? getToken : undefined,
        user,
        account: <div ref={mount} />,
      });
  }, [userId, isLoaded, user, getToken, onChange]);
  if (!node) return null;
  return createPortal(
    userId ? (
      <UserButton />
    ) : (
      <SignInButton mode="modal">
        <button className="login" aria-label="Sign in">
          <UserRound />
          Sign in
        </button>
      </SignInButton>
    ),
    node,
  );
}
export default function Account({
  publishableKey,
  onChange,
}: {
  publishableKey: string;
  onChange: Change;
}) {
  return (
    <ClerkProvider
      publishableKey={publishableKey}
      appearance={{ baseTheme: dark }}
    >
      <Session onChange={onChange} />
    </ClerkProvider>
  );
}
