/* ---- demo_c.c -------------------------------------------------------------
 * Placeholder main for tasks 1.1 and 1.2: proves the ported platform base
 * builds, links and runs (blink + "hello" over the VCP), and that the C++
 * translation unit next door had its static constructors run before this
 * function was entered. The real C demo against mirtos.h replaces this in
 * Sprint 5, and apps/ctor_probe.{h,cpp} goes with it.
 */
#include "board.h"
#include "ctor_probe.h"

/* Placed by board/g474/linker.ld and walked by __libc_init_array. The array is
 * empty until some translation unit contributes a dynamic initialiser, so a
 * non-zero length is the link-time statement that constructors exist at all;
 * ctor_probe_flags() and ctor_probe_order() are the runtime statement that
 * they ran. Checking both matters: if the C++ TU were dropped from the build
 * every ctor_probe_*() value would be a link error rather than a quiet zero,
 * but if __libc_init_array were dropped from startup.s the flags would read 0
 * with a perfectly healthy .init_array sitting in flash. */
extern uint32_t __init_array_start[];
extern uint32_t __init_array_end[];

/* Every line reports the value it read and the value it required, so a board
 * that fails prints the discrepancy instead of just the word FAIL. Returns 0
 * on a match so main() can accumulate one verdict. */
static int check(const char *label, uint32_t got, uint32_t want)
{
    uart_puts(label);
    print_hex32(got);

    if (got == want) {
        uart_puts("  ok\r\n");
        return 0;
    }

    uart_puts("  FAIL (expected ");
    print_hex32(want);
    uart_puts(")\r\n");
    return 1;
}

/* Reads the four accessors in apps/ctor_probe.cpp and the two linker symbols
 * above. Runs before anything else in main() touches the C++ TU, so the only
 * code that can have written those values is the constructors themselves. */
static void verify_static_ctors(void)
{
    /* Pointer difference in uint32_t units; both symbols are 4-byte aligned by
     * the linker script, and one .init_array entry is one function pointer. */
    const uint32_t entries = (uint32_t)(__init_array_end - __init_array_start);
    int bad = 0;

    uart_puts("\r\nC++ static constructors (task 1.2)\r\n");

    bad += check("  .init_array entries  ", entries,                    CTOR_PROBE_INIT_ENTRIES);
    bad += check("  constructors ran     ", ctor_probe_flags(),         CTOR_PROBE_FLAGS_OK);
    bad += check("  construction order   ", ctor_probe_order(),         CTOR_PROBE_ORDER_OK);
    bad += check("  startup state seen   ", ctor_probe_startup(),       CTOR_PROBE_STARTUP_OK);
    bad += check("  guarded local static ", ctor_probe_local_static(),  CTOR_PROBE_LOCAL_OK);

    uart_puts(bad == 0
              ? "  => g++ TU linked, ctors ran after .data/.bss init, before main\r\n\r\n"
              : "  => STATIC CONSTRUCTOR CHECK FAILED\r\n\r\n");
}

int main(void)
{
    board_init();                                            // faults, LED, console

    uart_puts("\r\nhello from MiRTOS on " BOARD_NAME "\r\n");
    verify_static_ctors();                                   // before the tick, so the report cannot be interleaved

    sys_tick_init();                                         // 1 kHz tick; the handler blinks PA5

    for (;;) {
        delay_ms(1000U);
        uart_puts("tick ");
        print_hex32(millis());
        uart_puts("\r\n");
    }
}
