import { startTransition, type FormEvent } from "react";

/**
 * An `onSubmit` handler that sends the form to `action` without React's
 * automatic form reset.
 *
 * With `<form action>`, React resets the form after every action call. That
 * wipes what the user typed when the server returns an error, and the reset
 * doesn't restore even a controlled `<select>`. Submitting this way keeps the
 * fields as they were. The clicked submit button's name and value are
 * included, as in a native submission. (Unlike `<form action>`, a submit made
 * before the page's JavaScript loads isn't queued.)
 */
export function submitWithoutReset(action: (formData: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const submitter = event.nativeEvent instanceof SubmitEvent ? event.nativeEvent.submitter : null;
    const formData = new FormData(event.currentTarget, submitter);
    startTransition(() => action(formData));
  };
}
