# Ubuntu 24.04: its R 4.3 and Jupyter R kernel (IRkernel) packages are the ones the tests run on.
FROM ubuntu:24.04

# Python 3.12 for the service and the Python kernels; R with the packages most analyses start
# from. libgomp1: OpenMP for LightGBM and scikit-learn.
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
       ca-certificates python3 python3-venv libgomp1 \
       r-base-core r-cran-irkernel r-cran-httr r-cran-jsonlite \
       r-cran-ggplot2 r-cran-dplyr r-cran-tidyr r-cran-readr r-cran-data.table \
    && rm -rf /var/lib/apt/lists/*

ENV PATH=/opt/venv/bin:$PATH \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    MPLCONFIGDIR=/tmp/matplotlib

WORKDIR /app
COPY requirements.txt .
RUN python3 -m venv /opt/venv && pip install -r requirements.txt

COPY app.py kernels.py engine_keys.py sandbox_launch.py ./
COPY studio_lib ./studio_lib
# The `studio` R package. Everything under /app and /opt/venv is readable, not writable,
# by the kernels.
RUN mkdir -p studio_lib/r-lib \
    && R CMD INSTALL --no-test-load -l studio_lib/r-lib studio_lib/r/studio \
    && chmod -R a+rX /app /opt/venv

# Runs as root on purpose: it starts each kernel as its own unprivileged user (uid 61000+),
# with a memory cap, in a private folder under /tmp/kernels. Kernels never run as root.
ENV KERNEL_WORK_DIR=/tmp/kernels
EXPOSE 8080
# Shell form so $PORT expands (Cloud Run sets it). One worker on purpose: the running
# kernels live in this process.
CMD uvicorn app:app --host 0.0.0.0 --port ${PORT:-8080} --workers 1 --timeout-keep-alive 75
