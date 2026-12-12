# Práctica 7: Localidad y Cache Blocking — Soluciones

Todos los resultados están medidos en este equipo (AMD, L1D 32 KB, L2 512 KB, L3 4 MB)
con `gcc -O3`.

## Compilación y ejecución

```bash
gcc -O3 -o matrix1 matrix1.c
gcc -O3 -o matrix2 matrix2.c
gcc -O3 -o matrix3 matrix3.c
gcc -O3 -o transpose transpose.c

./matrix1
./matrix2
./matrix3
./transpose
```

---

## 1. Multiplicación de matrices: algoritmo básico

### Tamaños de cache

Salida de `lscpu -C`:

| Cache | Tamaño |
|---|---|
| L1D | 32 KB |
| L2 | 512 KB |
| L3 | 4 MB (8 MB en total) |

### Tabla de resultados del algoritmo `ijk`

| n | 1 matriz (n²·4 B) | 3 matrices (A, B y C) | GFLOP/s |
|---:|---:|---:|---:|
| 2048 | 16.777.216 B (16 MB) | 50.331.648 B (48 MB) | 0,274 |
| 1024 | 4.194.304 B (4 MB) | 12.582.912 B (12 MB) | 0,288 |
| 512 | 1.048.576 B (1 MB) | 3.145.728 B (3 MB) | 0,700 |
| 256 | 262.144 B (256 KB) | 786.432 B (768 KB) | 1,539 |
| 128 | 65.536 B (64 KB) | 196.608 B (192 KB) | 1,456 |
| 64 | 16.384 B (16 KB) | 49.152 B (48 KB) | 2,703 |

### ¿Para qué valores de n se excede la L2? ¿Y la L3?

- **L2 (512 KB):** `3·n²·4 > 524.288` ⇒ `n > 209`. Para las potencias de 2 probadas,
  exceden la L2 **n = 256, 512, 1024 y 2048** (todas salvo 64 y 128).
- **L3 (4 MB):** `3·n²·4 > 4.194.304` ⇒ `n > 591`. Exceden la L3 **n = 1024 y 2048**
  (con n = 512 las tres matrices ocupan 3 MB y aún caben).

### ¿El algoritmo básico es bueno o malo en localidad? ¿Por qué?

**Malo.** En el bucle interno (`k`):

- `A[k+i*n]` se recorre con stride 1 → buena localidad espacial.
- `B[j+k*n]` se recorre con **stride n** → cada acceso cae en una línea de cache
  distinta y solo se aprovecha 1 de los 16 `float` de la línea.
- `C[i*n+j]` es siempre el mismo elemento (stride 0) → buena localidad temporal,
  pero para un único dato.

Además, la reutilización de `B` entre iteraciones de `j` solo es efectiva si `B`
cabe en cache.

### ¿Por qué disminuyen drásticamente las prestaciones para n grande?

Porque el rendimiento depende de que `B` (la matriz que se reutiliza en las `n`
iteraciones de `j`) quepa en cache:

- `B` ocupa `n²·4` bytes: 256 KB para n = 256 (cabe en L2), 1 MB para n = 512
  (ya no cabe en L2), 4 MB para n = 1024 (justo el tamaño de L3) y 16 MB para
  n = 2048 (no cabe en L3).
- Al superar la capacidad de la cache, desaparece la reutilización temporal: cada
  una de las `n` pasadas sobre `B` vuelve a leerla de memoria principal.
- Es un efecto **umbral**, no gradual: mientras el conjunto de trabajo cabe, casi
  todos los accesos aciertan; cuando no cabe, las líneas se van expulsando antes de
  reutilizarse y prácticamente todos los accesos fallan. El coste pasa de decenas
  de ciclos (L1/L2) a cientos (memoria), y por eso la caída es abrupta.

---

## 2. Los 6 órdenes de bucles (`matrix2.c`)

Resultados con n = 1024:

| Orden | GFLOP/s |
|---|---:|
| ijk | 0,191 |
| **ikj** | **7,286** |
| jik | 0,212 |
| jki | 0,077 |
| kij | 4,232 |
| kji | 0,078 |

- **Mejor:** `ikj` (7,286 GFLOP/s), seguido de `kij` (4,232 GFLOP/s).
- **Peores:** `jki` y `kji` (≈0,08 GFLOP/s), unas **95 veces** más lentas que `ikj`.

### ¿Los índices del bucle interno orientan la elección?

Sí. La matriz está almacenada por filas (row-major), así que el bucle interno debe
recorrer el **último índice (`j`)** para que los accesos sean contiguos (stride 1):

- `ikj` y `kij` tienen `j` en el bucle interno: `B[j+k*n]` y `C[i*n+j]` se recorren
  secuencialmente. Son las mejores.
- `ikj` gana a `kij` porque, además, `A[k+i*n]` se recorre secuencialmente en el
  bucle `k`; en `kij`, `A` se recorre con stride `n` en el bucle `i`.
- `jki` y `kji` tienen `i` en el bucle interno: tanto `A[k+i*n]` como `C[i*n+j]`
  se acceden con stride `n`, desperdiciando casi toda la línea de cache. Son las
  peores.
- `ijk` y `jik` tienen `k` en el bucle interno: `B` se accede con stride `n`, pero
  `A` es secuencial y `C` es fijo; quedan en una posición intermedia.

---

## 3. `matrix1.c` con la mejor ordenación (`ikj`)

Resultados medidos:

| n | `ijk` original | `ikj` optimizado | Mejora |
|---:|---:|---:|---:|
| 2048 | 0,274 | 5,684 | 20,7× |
| 1024 | 0,288 | 13,205 | 45,9× |
| 512 | 0,700 | 18,940 | 27,1× |
| 256 | 1,539 | 24,192 | 15,7× |
| 128 | 1,456 | 23,173 | 15,9× |
| 64 | 2,703 | 20,972 | 7,8× |

### ¿Por qué aún se degrada para n grande?

Porque la ordenación `ikj` mejora la **localidad espacial**, pero no la
**reutilización temporal** de `B` entre filas: para cada `i` se vuelve a recorrer
toda la matriz `B` (`n` pasadas completas). Para n = 2048, `B` ocupa 16 MB y no cabe
en la L3 de 4 MB, por lo que se lee de memoria principal una y otra vez. Se necesita
**cache blocking** para reducir el conjunto de trabajo y reutilizar cada bloque de
`B` mientras esté en cache.

---

## 4. Transposición de matrices con cache blocking (`transpose.c`)

### Cuestiones

- **¿Cuántos bucles?** Cuatro: dos para recorrer los bloques (`bi`, `bj`) y dos para
  recorrer los elementos dentro de cada bloque (`i`, `j`).
- **¿Objetivo de los dos primeros bucles?** Recorrer las submatrices (bloques) en
  que se divide la matriz, colocando cada bloque en su posición final dentro de la
  matriz transpuesta.
- **¿Rango de cada bucle?**
  - `bi = 0 .. n-1` con paso `BLOCKSIZE`
  - `bj = 0 .. n-1` con paso `BLOCKSIZE`
  - `i = bi .. min(bi+BLOCKSIZE, n)-1`
  - `j = bj .. min(bj+BLOCKSIZE, n)-1`
- **¿Incremento de los índices?** Los dos primeros avanzan de `BLOCKSIZE` en
  `BLOCKSIZE`; los dos interiores avanzan de 1 en 1.

### Implementación

```c
void transpose_blocking( int n, int *dst, int *src ) {
    int bi,bj,i,j;

    for( bi = 0; bi < n; bi += BLOCKSIZE )
        for( bj = 0; bj < n; bj += BLOCKSIZE )
            for( i = bi; i < bi+BLOCKSIZE && i < n; i++ )
                for( j = bj; j < bj+BLOCKSIZE && j < n; j++ )
                    dst[j+i*n] = src[i+j*n];
}
```

### Resultados (n = 8192, `BLOCKSIZE = 8`)

| Versión | Tiempo |
|---|---:|
| Original | 9.914,07 ms |
| Cache blocking | 334,12 ms |

**Mejora ≈ 29,7×.** Sin blocking, la lectura `src[i+j*n]` tiene stride `n`: cada
elemento leído está en una línea distinta y, entre dos iteraciones consecutivas de
`i`, se recorre toda la matriz, de modo que las líneas se expulsan antes de
reutilizarse. Con bloques de 8×8, las líneas de `src` que se cargan para un bloque
permanecen en L1 mientras se procesan sus 8 filas, aprovechando los 8 enteros de cada
línea; las escrituras en `dst` también se mantienen en cache.

---

## 5. Multiplicación de matrices con cache blocking (`matrix3.c`)

Se parte de la mejor ordenación (`ikj`) y se aplica blocking a los dos bucles más
externos (`i` y `k`):

```c
void multMat_blocking( int n, float *A, float *B, float *C ) {
    int ii,kk,i,k,j,iend,kend;

    for( ii = 0; ii < n; ii += BLOCKSIZE ) {
        iend = (ii + BLOCKSIZE < n) ? ii + BLOCKSIZE : n;
        for( kk = 0; kk < n; kk += BLOCKSIZE ) {
            kend = (kk + BLOCKSIZE < n) ? kk + BLOCKSIZE : n;
            for( i = ii; i < iend; i++ )
                for( k = kk; k < kend; k++ )
                    for( j = 0; j < n; j++ )
                        C[i*n+j] += A[k+i*n]*B[j+k*n];
        }
    }
}
```

### Resultados (`BLOCKSIZE = 256`)

| n | Sin blocking | Con blocking | Mejora |
|---:|---:|---:|---:|
| 4096 | 5,871 | 12,587 | 2,14× |
| 2048 | 5,813 | 18,945 | 3,26× |
| 1024 | 14,220 | 18,712 | 1,32× |
| 512 | 17,345 | 18,891 | 1,09× |
| 256 | 18,947 | 17,137 | 0,90× |

La mejora es mayor cuanto más grandes son las matrices: con blocking, el bloque de
`B` que se reutiliza ocupa `BLOCKSIZE·n·4` bytes (2 MB para n = 2048 y 4 MB para
n = 4096), mucho menos que la matriz completa (16 MB y 64 MB respectivamente), por
lo que cabe en L3 y se reutiliza para las 256 filas de `i`. Para n ≤ 512 las
matrices ya caben en cache y el blocking no aporta nada (incluso añade una pequeña
sobrecarga), como era de esperar.
