/** Anyone can call a Server Action with other values than a form: they count as an empty form, not as an error of the server */
export const asForm = (value: unknown): FormData => (value instanceof FormData ? value : new FormData())
