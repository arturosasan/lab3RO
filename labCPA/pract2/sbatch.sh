#!/bin/sh
#SBATCH --nodes=4
#SBATCH --ntasks=6
#SBATCH --time=5:00
#SBATCH --partition=cpa
scontrol show hostnames $SLURM_JOB_NODELIST
mpiexec newton -c(num_version)

