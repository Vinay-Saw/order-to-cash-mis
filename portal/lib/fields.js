/**
 * Accessibility props for a form field. When the server rejected the form because of this field
 * (the action redirects back with ?field=<name>), the field is marked invalid, points at the error
 * message (#form-error, rendered by <Flash>) and takes focus so the user lands on it.
 */
export function fieldProps(searchParams, name, id = `f-${name}`) {
  const invalid = !!searchParams?.error && searchParams?.field === name;
  return {
    id,
    name,
    "aria-invalid": invalid || undefined,
    "aria-describedby": invalid ? "form-error" : undefined,
    autoFocus: invalid || undefined,
  };
}
