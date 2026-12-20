import React from "react";
import { fireEvent, render, screen } from "../../../test-utils";
import { ipcRenderer } from "../../../electronBridge";
import ProfileReview from "./ProfileReview";
jest.mock("../../../electronBridge");

const invoke = ipcRenderer.invoke as jest.Mock;
const binding = { name: "fixture.zcash", address: "example-UA", issuedAt: 100, purpose: "demo" };
const matched = () => ({
  ok: true,
  binding,
  current: {
    name: binding.name,
    address: binding.address,
    tip: 100,
    height: 92,
    confirmations: 9,
    checkedAt: Date.now(),
  },
});
const byName = (name: string) => screen.getByRole("button", { name });
const submit = () => {
  render(<ProfileReview />);
  fireEvent.click(byName("Review PredictionVault recipient"));
  fireEvent.change(screen.getByLabelText("Local data link"), { target: { value: "pv-zns:1:fixture" } });
  expect(invoke).not.toHaveBeenCalled();
  fireEvent.click(byName("Check signature"));
};
beforeEach(() => {
  invoke.mockReset();
  HTMLDialogElement.prototype.showModal = function show() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
});
it("requires a separate explicit opt-in for both lookups and ends without payment", async () => {
  invoke
    .mockResolvedValueOnce({ ok: true, binding })
    .mockResolvedValueOnce(matched())
    .mockResolvedValueOnce({ ...matched(), repeated: true });
  submit();
  expect(await screen.findByText("Look up now")).toBeDisabled();
  expect(screen.getByText(/status, list_names pages and status again/)).toBeInTheDocument();
  expect(byName("Cancel review")).toBeEnabled();
  expect(invoke).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(byName("Look up now"));
  expect(await screen.findByText("Recheck & review")).toBeDisabled();
  expect(screen.getByText(/Name ownership is unproved/)).toBeInTheDocument();
  expect(screen.getAllByText("example-UA")).toHaveLength(2);
  expect(invoke).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(byName("Recheck & review"));
  expect(await screen.findByText("Review complete · no transaction")).toBeInTheDocument();
  expect(invoke.mock.calls.map(([channel, data]) => [channel, data.action, data.consent, data.chain])).toEqual([
    ["zns:review-profile", "inspect", false, "test"],
    ["zns:review-profile", "lookup", true, "test"],
    ["zns:review-profile", "repeat", true, "test"],
  ]);
});
it.each(["signature", "missing", "network", "name", "profile", "pin", "format"])(
  "rejects %s before lookup",
  async (reason) => {
    invoke.mockResolvedValueOnce({ ok: false, reason });
    submit();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(invoke).toHaveBeenCalledTimes(1);
  },
);
it.each(["changed", "stale", "offline", "unavailable", "expired", "not-found", "registry"])(
  "cannot advance after %s on repeat",
  async (reason) => {
    invoke
      .mockResolvedValueOnce({ ok: true, binding })
      .mockResolvedValueOnce(matched())
      .mockResolvedValueOnce({ ok: false, reason });
    submit();
    fireEvent.click(await screen.findByRole("checkbox"));
    fireEvent.click(byName("Look up now"));
    await screen.findByText("Recheck & review");
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(byName("Recheck & review"));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText("Review complete · no transaction")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(invoke).toHaveBeenCalledTimes(3);
  },
);
