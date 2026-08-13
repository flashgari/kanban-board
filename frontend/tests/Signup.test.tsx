import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { Signup } from "../src/pages/Signup";
import { useAuthStore } from "../src/state/auth";
import { api, ApiError } from "../src/api";

vi.mock("../src/api", () => ({
  api: { signup: vi.fn() },
  ApiError: class ApiError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.getState().clear();
});

function renderSignup() {
  return render(
    <MemoryRouter>
      <Signup />
    </MemoryRouter>
  );
}

describe("Signup", () => {
  it("submits and stores the session on success", async () => {
    vi.mocked(api.signup).mockResolvedValue({
      user: { id: "u1", email: "new@example.com" },
      accessToken: "access-token",
      refreshToken: "refresh-token",
    });

    renderSignup();
    await userEvent.type(screen.getByLabelText(/email/i), "new@example.com");
    await userEvent.type(screen.getByLabelText(/password/i), "password123");
    await userEvent.click(screen.getByRole("button", { name: /^sign up$/i }));

    await waitFor(() => expect(api.signup).toHaveBeenCalledWith("new@example.com", "password123"));
    await waitFor(() => expect(useAuthStore.getState().accessToken).toBe("access-token"));
  });

  it("shows an error when the email is already registered", async () => {
    vi.mocked(api.signup).mockRejectedValue(new ApiError(409, "email already registered"));

    renderSignup();
    await userEvent.type(screen.getByLabelText(/email/i), "dup@example.com");
    await userEvent.type(screen.getByLabelText(/password/i), "password123");
    await userEvent.click(screen.getByRole("button", { name: /^sign up$/i }));

    expect(await screen.findByText("email already registered")).toBeInTheDocument();
  });
});
