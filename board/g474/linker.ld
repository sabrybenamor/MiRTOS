
/* Entry Point */
ENTRY(Reset_Handler)

/* Memories definition */
MEMORY
{
  CCMRAM  (xrw)   : ORIGIN = 0x10000000,   LENGTH = 32K
  SRAM1   (xrw)   : ORIGIN = 0x20000000,   LENGTH = 80K
  SRAM2   (xrw)   : ORIGIN = 0x20014000,   LENGTH = 16K
  FLASH    (rx)   : ORIGIN = 0x08000000,   LENGTH = 512K
}

/*
 * Stack
 * -----
 * Explicitly sized and explicitly placed, rather than "whatever RAM is left".
 *
 *   _estack       top of the stack (initial SP, vector table entry 0)
 *   _stack_floor  bottom of the stack -- the lowest address the SP may reach
 *
 * The stack is pinned to the top of SRAM1 at a fixed address (see the .stack
 * section), so if .data/.bss ever grow into it the link fails instead of
 * silently producing firmware that corrupts itself at runtime.
 *
 * _stack_floor must be 32-byte aligned: the MPU guard region that will sit at
 * the floor to catch overflow is 32 bytes, and an ARMv7-M MPU region must be
 * aligned to its own size. The ASSERT below enforces this if _stack_size or
 * the SRAM1 geometry is ever changed.
 */
_stack_size  = 4K;
_estack      = ORIGIN(SRAM1) + LENGTH(SRAM1);   /* 0x20014000 */
_stack_floor = _estack - _stack_size;           /* 0x20013000 */

ASSERT((_stack_floor & 0x1F) == 0,
       "linker: _stack_floor is not 32-byte aligned -- MPU stack guard region cannot be placed")

/* Sections */
SECTIONS
{

  .isr_vector :
  {
    . = ALIGN(4);
    KEEP(*(.isr_vector)) /* Startup code */
    . = ALIGN(4);
  } >FLASH


  .text :
  {
    . = ALIGN(4);
    *(.text)           /* .text sections (code) */
    *(.text*)          /* .text* sections (code) */
    *(.glue_7)         /* glue arm to thumb code */
    *(.glue_7t)        /* glue thumb to arm code */
    *(.eh_frame)

    KEEP (*(.init))
    KEEP (*(.fini))

    . = ALIGN(4);
    _etext = .;        /* define a global symbols at end of code */
  } >FLASH

  /* Constant data into "FLASH" Rom type memory */
  .rodata :
  {
    . = ALIGN(4);
    *(.rodata)         /* .rodata sections (constants, strings, etc.) */
    *(.rodata*)        /* .rodata* sections (constants, strings, etc.) */
    . = ALIGN(4);
  } >FLASH

  .ARM.extab (READONLY) : 
  {
    . = ALIGN(4);
    *(.ARM.extab* .gnu.linkonce.armextab.*)
    . = ALIGN(4);
  } >FLASH

  .ARM (READONLY) : /* The "READONLY" keyword is only supported in GCC11 and later, remove it if using GCC10 or earlier. */
  {
    . = ALIGN(4);
    __exidx_start = .;
    *(.ARM.exidx*)
    __exidx_end = .;
    . = ALIGN(4);
  } >FLASH

  .preinit_array (READONLY) : /* The "READONLY" keyword is only supported in GCC11 and later, remove it if using GCC10 or earlier. */
  {
    . = ALIGN(4);
    PROVIDE_HIDDEN (__preinit_array_start = .);
    KEEP (*(.preinit_array*))
    PROVIDE_HIDDEN (__preinit_array_end = .);
    . = ALIGN(4);
  } >FLASH

  .init_array (READONLY) : /* The "READONLY" keyword is only supported in GCC11 and later, remove it if using GCC10 or earlier. */
  {
    . = ALIGN(4);
    PROVIDE_HIDDEN (__init_array_start = .);
    KEEP (*(SORT(.init_array.*)))
    KEEP (*(.init_array*))
    PROVIDE_HIDDEN (__init_array_end = .);
    . = ALIGN(4);
  } >FLASH

  .fini_array (READONLY) : /* The "READONLY" keyword is only supported in GCC11 and later, remove it if using GCC10 or earlier. */
  {
    . = ALIGN(4);
    PROVIDE_HIDDEN (__fini_array_start = .);
    KEEP (*(SORT(.fini_array.*)))
    KEEP (*(.fini_array*))
    PROVIDE_HIDDEN (__fini_array_end = .);
    . = ALIGN(4);
  } >FLASH

  /* Used by the startup to initialize data */
  _sidata = LOADADDR(.data);

  /* Initialized data sections into "SRAM1" Ram type memory */
  .data :
  {
    . = ALIGN(4);
    _sdata = .;        /* create a global symbol at data start */
    *(.data)           /* .data sections */
    *(.data*)          /* .data* sections */
    *(.RamFunc)        /* .RamFunc sections */
    *(.RamFunc*)       /* .RamFunc* sections */

    . = ALIGN(4);
    _edata = .;        /* define a global symbol at data end */

  } >SRAM1 AT> FLASH

  /* Uninitialized data section into "SRAM1" Ram type memory */
  . = ALIGN(4);
  .bss :
  {
    /* This is used by the startup in order to initialize the .bss section */
    _sbss = .;         /* define a global symbol at bss start */
    __bss_start__ = _sbss;
    *(.bss)
    *(.bss*)
    *(COMMON)

    . = ALIGN(4);
    _ebss = .;         /* define a global symbol at bss end */
    __bss_end__ = _ebss;
  } >SRAM1

  /* End of statically allocated SRAM1. No heap: nothing calls malloc(). */
  PROVIDE ( end  = _ebss );
  PROVIDE ( _end = _ebss );

  /*
   * Reset-surviving crash record, in SRAM2.
   * -------------------------------------
   * NOLOAD, so it contributes nothing to the image, and deliberately outside
   * _sbss.._ebss so Reset_Handler's bss-zeroing loop never touches it. Content
   * therefore survives a warm reset, which is what lets a fault be captured
   * here, reset the part, and be reported on the next boot.
   *
   * Place objects here with __attribute__((section(".noinit"))). Validity must
   * be established by the record itself (magic + CRC), never assumed: after a
   * cold start this memory is whatever the SRAM powered up with.
   */
  .noinit ORIGIN(SRAM2) + LENGTH(SRAM2) - 256 (NOLOAD) :
  {
    . = ALIGN(4);
    _snoinit = .;
    KEEP(*(.noinit))
    . = ALIGN(4);
    _enoinit = .;
  } >SRAM2

  ASSERT(_enoinit <= ORIGIN(SRAM2) + LENGTH(SRAM2),
         "linker: .noinit crash record overflowed the top 256 bytes of SRAM2")

  /*
   * The 4K stack, pinned at _stack_floor rather than simply following .bss.
   * NOLOAD: it occupies address space but contributes nothing to the image.
   * Because the address is fixed, .data/.bss growing past _stack_floor is a
   * link-time overlap error, not a runtime mystery.
   */
  .stack _stack_floor (NOLOAD) :
  {
    . = . + _stack_size;
  } >SRAM1

  ASSERT(_ebss <= _stack_floor,
         "linker: SRAM1 exhausted -- .data + .bss have grown into the 4K stack")

  /* Remove information from the compiler libraries */
  /DISCARD/ :
  {
    libc.a ( * )
    libm.a ( * )
    libgcc.a ( * )
  }

  .ARM.attributes 0 : { *(.ARM.attributes) }
}
