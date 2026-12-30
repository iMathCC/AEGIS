export function FormError({ message }: { readonly message: string | null }) {
  if (message === null) return null;
  return (
    <p role="alert" className="mt-2 text-sm text-destructive">
      {message}
    </p>
  );
}
