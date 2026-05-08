# Dockerfile for running the current CDP Chrome with its flags
FROM ubuntu:22.04

# Avoid prompts from apt during build
ENV DEBIAN_FRONTEND=noninteractive

# Install Chrome and Xvfb (X virtual framebuffer)
# We use Xvfb because the Browser Control architecture requires a "dedicated visible Chrome window"
# to prevent screencast frames from being clipped, which happens in pure headless mode.
RUN apt-get update && apt-get install -y \
    wget \
    gnupg \
    xvfb \
    && wget -q -O - https://dl-ssl.google.com/linux/linux_signing_key.pub | apt-key add - \
    && sh -c 'echo "deb [arch=amd64] http://dl.google.com/linux/chrome/deb/ stable main" >> /etc/apt/sources.list.d/google.list' \
    && apt-get update \
    && apt-get install -y google-chrome-stable \
    && rm -rf /var/lib/apt/lists/*

# Create a non-root user to run Chrome securely
RUN useradd -m -G audio,video chromeuser
USER chromeuser
WORKDIR /home/chromeuser

# Expose the CDP port
EXPOSE 9222

# Virtual display port
ENV DISPLAY=:99

# The entrypoint starts Xvfb in the background, then starts Chrome with all the required flags.
# Notes on Docker-specific flags added to the existing set:
# - `--no-sandbox`: Required to run Chrome in standard Docker containers without privilege escalation.
# - `--disable-gpu`: Often necessary in software-rendering Docker setups (Xvfb).
# - `--disable-dev-shm-usage`: Uses /tmp instead of /dev/shm, as Docker's default /dev/shm is usually too small (64MB) and causes Chrome to crash.
CMD Xvfb :99 -screen 0 1920x1080x24 -ac & \
    google-chrome-stable \
    # ---------------- CDP / Remote Debugging Flags ----------------
    # Bind CDP to all network interfaces (0.0.0.0) in Docker so the host or other containers can connect.
    # Locally this is usually 127.0.0.1.
    --remote-debugging-address=0.0.0.0 \
    # The port exposed for Chrome DevTools Protocol (CDP) commands and WebSocket sessions.
    --remote-debugging-port=9222 \
    # Use an isolated profile directory so state does not persist unexpectedly across restarts.
    --user-data-dir=/tmp/browser-control-chrome-profile \
    # ---------------- Privacy & Background Noise Reduction Flags ----------------
    # Disables background networking (extensions, safe browsing, translate, component updates, UMA).
    --disable-background-networking \
    # Disables throttling of timers in background tabs, ensuring pages keep running normally when hidden.
    --disable-background-timer-throttling \
    # Prevents rendering and state from being throttled when the Chrome window is occluded (covered by others).
    --disable-backgrounding-occluded-windows \
    # Explicitly prevents Chrome components from silently updating in the background.
    --disable-component-update \
    # Disables page load optimization hints fetching and autofill server telemetry.
    --disable-features=OptimizationHints,AutofillServerCommunication \
    # Prevents background renderer processes from being assigned lower CPU priority.
    --disable-renderer-backgrounding \
    # Completely disables syncing to a Google account.
    --disable-sync \
    # Gathers metrics but stops Chrome from phoning home to Google servers.
    --metrics-recording-only \
    # Stops Chrome from asking to be the default browser on startup.
    --no-default-browser-check \
    # Bypasses the First Run welcome screens and setup prompts.
    --no-first-run \
    # ---------------- Window & Execution Flags ----------------
    # Forces opening a fresh window.
    --new-window \
    # ---------------- Docker Specific Stability Flags ----------------
    --no-sandbox \
    --disable-gpu \
    --disable-dev-shm-usage \
    # Target URL on startup
    about:blank
