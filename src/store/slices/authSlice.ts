import { createSlice, createAsyncThunk, PayloadAction } from "@reduxjs/toolkit";
import {
  AuthState,
  User,
  UserRegistrationData,
  ProfileUpdateRequest,
} from "@/types/auth";
import { authService } from "@/services/authService";

// Initial state
const initialState: AuthState = {
  sessionStatus: "idle",
  isAuthenticated: false,
  user: null,
  token: null,
  loading: false,
  error: null,
};

// Async thunks
export const loginUser = createAsyncThunk(
  "auth/loginUser",
  async (userData: { user: User; token: string }, { rejectWithValue }) => {
    try {
      // Return the user data and token directly
      return {
        success: true,
        data: {
          user: userData.user,
          token: userData.token,
        },
      };
    } catch (error: unknown) {
      return rejectWithValue(
        error instanceof Error ? error.message : "Login failed"
      );
    }
  }
);

export const registerUser = createAsyncThunk(
  "auth/registerUser",
  async (userData: UserRegistrationData, { rejectWithValue }) => {
    try {
      const response = await authService.registerUser(userData);
      return response;
    } catch (error: unknown) {
      return rejectWithValue(
        error instanceof Error ? error.message : "Registration failed"
      );
    }
  }
);

export const checkMembership = createAsyncThunk(
  "auth/checkMembership",
  async (userId: number, { rejectWithValue }) => {
    try {
      const response = await authService.checkUserMembership(userId);
      return response;
    } catch (error: unknown) {
      return rejectWithValue(
        error instanceof Error ? error.message : "Failed to check membership"
      );
    }
  }
);

export const fetchUserProfile = createAsyncThunk(
  "auth/fetchUserProfile",
  async (_, { rejectWithValue }) => {
    try {
      const userData = await authService.getUserProfile();
      return userData;
    } catch (error: unknown) {
      return rejectWithValue(
        error instanceof Error ? error.message : "Failed to fetch user profile"
      );
    }
  }
);

export const logoutUser = createAsyncThunk(
  "auth/logoutUser",
  async (_, { rejectWithValue }) => {
    try {
      await authService.logout();
      return true;
    } catch (error: unknown) {
      return rejectWithValue(
        error instanceof Error ? error.message : "Logout failed"
      );
    }
  }
);

export const updateProfile = createAsyncThunk(
  "auth/updateProfile",
  async (updateData: ProfileUpdateRequest, { rejectWithValue }) => {
    try {
      const response = await authService.updateProfile(updateData);
      return response;
    } catch (error: unknown) {
      return rejectWithValue(
        error instanceof Error ? error.message : "Failed to update profile"
      );
    }
  }
);

export const loadUserFromStorage = createAsyncThunk(
  "auth/loadUserFromStorage",
  async (_, { rejectWithValue }) => {
    try {
      const token = authService.getCurrentToken();
      if (!token) return null;

      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 8000);
      try {
        // The profile endpoint validates the token and returns the current account in one request.
        const user = await authService.getUserProfile(token, controller.signal);
        if (authService.getCurrentToken() !== token) return null;
        sessionStorage.setItem("user_data", JSON.stringify(user));
        return { token, user };
      } catch (error) {
        if (authService.getCurrentToken() !== token) return null;
        const status = (error as { status?: number })?.status;
        if (status !== 401 && status !== 403 && status !== 404) throw error;
        sessionStorage.removeItem("auth_token");
        sessionStorage.removeItem("user_data");
        return null;
      } finally {
        window.clearTimeout(timeout);
      }
    } catch {
      return rejectWithValue("We couldn’t check your sign-in. Please try again.");
    }
  },
  {
    condition: (_, { getState }) => {
      const { auth } = getState() as { auth: AuthState };
      return auth.sessionStatus === "idle" || auth.sessionStatus === "unavailable";
    },
  },
);

// Auth slice
const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    clearError: (state) => {
      state.error = null;
    },
    setLoading: (state, action: PayloadAction<boolean>) => {
      state.loading = action.payload;
    },
    updateUser: (state, action: PayloadAction<Partial<User>>) => {
      if (state.user) {
        state.user = { ...state.user, ...action.payload };
        // Update session storage
        sessionStorage.setItem("user_data", JSON.stringify(state.user));
      }
    },
  },
  extraReducers: (builder) => {
    builder
      // Login user
      .addCase(loginUser.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(loginUser.fulfilled, (state, action) => {
        state.loading = false;
        if (action.payload.success && action.payload.data) {
          state.sessionStatus = "ready";
          state.isAuthenticated = true;
          state.user = action.payload.data.user;
          state.token = action.payload.data.token;
          state.error = null;

          // Store in session storage
          sessionStorage.setItem("auth_token", action.payload.data.token);
          sessionStorage.setItem(
            "user_data",
            JSON.stringify(action.payload.data.user)
          );
        } else {
          state.error = "Login failed";
        }
      })
      .addCase(loginUser.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload as string;
      })

      // Register user
      .addCase(registerUser.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(registerUser.fulfilled, (state, action) => {
        state.loading = false;
        if (action.payload.success && action.payload.data) {
          state.sessionStatus = "ready";
          state.isAuthenticated = true;
          state.user = action.payload.data.user;
          state.token = action.payload.data.token;
          state.error = null;

          // Store in session storage
          sessionStorage.setItem("auth_token", action.payload.data.token);
          sessionStorage.setItem(
            "user_data",
            JSON.stringify(action.payload.data.user)
          );
        } else {
          state.error = action.payload.message || "Registration failed";
        }
      })
      .addCase(registerUser.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload as string;
      })

      // Check membership
      .addCase(checkMembership.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(checkMembership.fulfilled, (state, action) => {
        state.loading = false;
        if (state.user && action.payload) {
          state.user.hasMembership = action.payload.hasMembership;
          state.user.membershipInfo = action.payload.membershipInfo;
          // Add support for multiple memberships
          state.user.memberships = action.payload.memberships;

          // Update session storage
          sessionStorage.setItem("user_data", JSON.stringify(state.user));
        }
      })
      .addCase(checkMembership.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload as string;
      })

      // Logout user
      .addCase(logoutUser.fulfilled, (state) => {
        state.sessionStatus = "ready";
        state.isAuthenticated = false;
        state.user = null;
        state.token = null;
        state.loading = false;
        state.error = null;

        // Clear session storage
        sessionStorage.removeItem("auth_token");
        sessionStorage.removeItem("user_data");
      })

      .addCase(loadUserFromStorage.pending, (state) => {
        state.sessionStatus = "checking";
      })
      .addCase(loadUserFromStorage.fulfilled, (state, action) => {
        if (state.sessionStatus !== "checking") return;
        state.sessionStatus = "ready";
        state.isAuthenticated = Boolean(action.payload);
        state.user = action.payload?.user ?? null;
        state.token = action.payload?.token ?? null;
      })
      .addCase(loadUserFromStorage.rejected, (state) => {
        if (state.sessionStatus === "checking") state.sessionStatus = "unavailable";
      })

      // Update profile (no global loading state)
      .addCase(updateProfile.pending, (state) => {
        // Don't set global loading state for profile updates
        state.error = null;
      })
      .addCase(updateProfile.fulfilled, (state, action) => {
        if (action.payload.success && action.payload.data) {
          state.user = action.payload.data.user;
          state.error = null;
        } else {
          state.error = action.payload.message || "Profile update failed";
        }
      })
      .addCase(updateProfile.rejected, (state, action) => {
        state.error = action.payload as string;
      })

      // Fetch user profile
      .addCase(fetchUserProfile.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchUserProfile.fulfilled, (state, action) => {
        state.loading = false;
        state.user = action.payload;
        state.error = null;

        // Update session storage
        sessionStorage.setItem("user_data", JSON.stringify(action.payload));
      })
      .addCase(fetchUserProfile.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload as string;
      });
  },
});

export const { clearError, setLoading, updateUser } = authSlice.actions;
export default authSlice.reducer;
