import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { Login } from "../src/pages/Login";
import { useAuthStore } from "../src/state/auth";
import { api, ApiError } from "../src/api";

vi.mock("../src/api", () => ({
  api: { login: vi.fn() },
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

function renderLogin() {
  return render(
    <MemoryRouter>
      <Login />
    </MemoryRouter>
  );
}

describe("Login", () => {
  it("submits email and password and stores the session on success", async () => {
    vi.mocked(api.login).mockResolvedValue({
      user: { id: "u1", email: "a@example.com" },
      accessToken: "access-token",
      refreshToken: "refresh-token",
    });

    renderLogin();
    await userEvent.type(screen.getByLabelText(/email/i), "a@example.com");
    await userEvent.type(screen.getByLabelText(/password/i), "password123");
    await userEvent.click(screen.getByRole("button", { name: /log in/i }));

    await waitFor(() => expect(api.login).toHaveBeenCalledWith("a@example.com", "password123"));
    await waitFor(() => expect(useAuthStore.getState().accessToken).toBe("access-token"));
    expect(useAuthStore.getState().user).toEqual({ id: "u1", email: "a@example.com" });
  });

  it("shows an error message on invalid credentials and does not store a session", async () => {
    vi.mocked(api.login).mockRejectedValue(new ApiError(401, "invalid email or password"));

    renderLogin();
    await userEvent.type(screen.getByLabelText(/email/i), "a@example.com");
    await userEvent.type(screen.getByLabelText(/password/i), "wrongpassword");
    await userEvent.click(screen.getByRole("button", { name: /log in/i }));

    expect(await screen.findByText("invalid email or password")).toBeInTheDocument();
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it("disables the submit button while submitting", async () => {
    let resolveLogin: (value: { user: { id: string; email: string }; accessToken: string; refreshToken: string }) => void;
    vi.mocked(api.login).mockReturnValue(
      new Promise((resolve) => {
        resolveLogin = resolve;
      })
    );

    renderLogin();
    await userEvent.type(screen.getByLabelText(/email/i), "a@example.com");
    await userEvent.type(screen.getByLabelText(/password/i), "password123");
    await userEvent.click(screen.getByRole("button", { name: /log in/i }));

    expect(screen.getByRole("button", { name: /logging in/i })).toBeDisabled();
    resolveLogin!({ user: { id: "u1", email: "a@example.com" }, accessToken: "t", refreshToken: "r" });
  });
});
