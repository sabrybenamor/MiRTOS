#ifndef CORE_ARMV7M_H
#define CORE_ARMV7M_H

#include <stdint.h>


#define SCB_AIRCR           (*(volatile uint32_t *)(0xE000ED0C))           // application interrupt and reset control register
#define AIRCR_VECTKEY       (0x5FAU<<16)                                    // write key: a write to AIRCR without it is ignored
#define AIRCR_PRIGROUP_MSK  (0x7U<<8)                                       // priority grouping: read back and preserved on write
#define AIRCR_SYSRESETREQ   (1U<<2)                                         // AIRCR bit 2: request a warm reset of the whole system



#define DSB()               __asm volatile ("dsb 0xF" ::: "memory")         // wait for all outstanding memory accesses to complete
#define ISB()               __asm volatile ("isb 0xF" ::: "memory")         // flush the pipeline after a context-altering write


#define SCB_VTOR            (*(volatile uint32_t *)(0xE000ED08))            // vector table offset: resets to 0, which is the flash alias at 0x00000000
#define SCB_SHCSR           (*(volatile unsigned int *)(0xE000ED24))        // system handler control and state register
#define MEMFAULTENA         (1U<<16)                                        // SHCSR bit 16: memory management fault enable
#define BUSFAULTENA         (1U<<17)                                        // SHCSR bit 17: bus fault enable
#define USGFAULTENA         (1U<<18)                                        // SHCSR bit 18: usage fault enable


#define CCR                 (*(volatile uint32_t *)(0xE000ED14))            // configuration and control register
#define CCR_DIV_0_TRP       (1U<<4)                                         // CCR bit 4: divide by zero trap enable


#define SCB_CFSR            (*(volatile uint32_t *)(0xE000ED28))            // configurable fault status
#define SCB_HFSR            (*(volatile uint32_t *)(0xE000ED2C))            // hard fault status
#define SCB_MMFAR           (*(volatile uint32_t *)(0xE000ED34))            // memmanage fault address
#define SCB_BFAR            (*(volatile uint32_t *)(0xE000ED38))            // bus fault address

#define CFSR_MMARVALID      (1U<<7)                                         // CFSR bit 7: MMFAR holds a real address
#define CFSR_BFARVALID      (1U<<15)                                        // CFSR bit 15: BFAR holds a real address



#define EXC_RETURN_SPSEL    (1U<<2)                                         // bit 2: set = the frame was stacked on PSP, clear = MSP
#define EXC_RETURN_MODE     (1U<<3)                                         // bit 3: set = returning to thread mode, clear = handler mode (nested fault)
#define EXC_RETURN_FTYPE    (1U<<4)                                         // bit 4: clear = extended frame, S0-S15 and FPSCR also stacked



__attribute__((always_inline)) static inline uint32_t get_msp(void)
{
    uint32_t sp;
    __asm volatile ("mrs %0, msp" : "=r" (sp));
    return sp;
}

__attribute__((always_inline)) static inline uint32_t get_psp(void)
{
    uint32_t sp;
    __asm volatile ("mrs %0, psp" : "=r" (sp));
    return sp;
}


#define STK_BASE            (0xE000E010UL)                                  // SysTick block base in the System Control Space
#define STK_CTRL            (*(volatile uint32_t *)(STK_BASE + 0x00UL))     // control and status register
#define STK_LOAD            (*(volatile uint32_t *)(STK_BASE + 0x04UL))     // reload value register
#define STK_VAL             (*(volatile uint32_t *)(STK_BASE + 0x08UL))     // current value register
#define STK_CTRL_ENABLE     (1U<<0)                                         // CTRL bit 0: counter enable
#define STK_CTRL_TICKINT    (1U<<1)                                         // CTRL bit 1: SysTick exception request enable
#define STK_CTRL_CLKSOURCE  (1U<<2)                                         // CTRL bit 2: 1 = processor clock (AHB), 0 = AHB/8
#define STK_LOAD_MAX        (0x00FFFFFFUL)                                  // the reload field is only 24 bits wide
#define SCB_SHPR3           (*(volatile uint32_t *)(0xE000ED20))            // system handler priority register 3 (bits 31:24 = SysTick)




#define MPU_BASE            (0xE000ED90UL)                                  // MPU block base in the System Control Space
#define MPU_TYPE            (*(volatile uint32_t *)(MPU_BASE + 0x00UL))     // how many regions this core actually implements
#define MPU_CTRL            (*(volatile uint32_t *)(MPU_BASE + 0x04UL))     // enable, background map, behaviour in HardFault/NMI
#define MPU_RNR             (*(volatile uint32_t *)(MPU_BASE + 0x08UL))     // region number: picks which region RBAR/RASR write
#define MPU_RBAR            (*(volatile uint32_t *)(MPU_BASE + 0x0CUL))     // region base address
#define MPU_RASR            (*(volatile uint32_t *)(MPU_BASE + 0x10UL))     // region size and attributes

#define MPU_TYPE_DREGION_POS (8U)                                           // TYPE bits 15:8: data region count, 8 on Cortex-M4
#define MPU_TYPE_DREGION_MSK (0xFFU << MPU_TYPE_DREGION_POS)

#define MPU_CTRL_ENABLE     (1U<<0)                                         // CTRL bit 0: turn the MPU on
#define MPU_CTRL_HFNMIENA   (1U<<1)                                         // CTRL bit 1: keep checking during HardFault and NMI
#define MPU_CTRL_PRIVDEFENA (1U<<2)                                         // CTRL bit 2: privileged code keeps the default map where no region covers

#define MPU_RBAR_VALID      (1U<<4)                                         // RBAR bit 4: take the region number from bits 3:0 rather than RNR
#define MPU_RBAR_REGION_MSK (0xFU)                                          // RBAR bits 3:0: that region number
#define MPU_RBAR_ADDR_MSK   (0xFFFFFFE0U)                                   // RBAR bits 31:5: base address, so 32-byte granularity at best

#define MPU_RASR_ENABLE     (1U<<0)                                         // RASR bit 0: enable this region
#define MPU_RASR_SIZE(n)    ((uint32_t)(n)<<1)                              // RASR bits 5:1: region spans 2^(n+1) bytes
#define MPU_RASR_SRD(mask)  ((uint32_t)(mask)<<8)                           // RASR bits 15:8: one bit per eighth of the region, 1 switches that eighth off
#define MPU_RASR_B          (1U<<16)                                        // RASR bit 16: bufferable
#define MPU_RASR_C          (1U<<17)                                        // RASR bit 17: cacheable
#define MPU_RASR_S          (1U<<18)                                        // RASR bit 18: shareable
#define MPU_RASR_TEX(v)     ((uint32_t)(v)<<19)                             // RASR bits 21:19: type extension, 0 for every region this project needs
#define MPU_RASR_AP(v)      ((uint32_t)(v)<<24)                             // RASR bits 26:24: access permission, one of the MPU_AP_ values
#define MPU_RASR_XN         (1U<<28)                                        // RASR bit 28: execute never

// Size field: n such that the region is 2^(n+1) bytes. 32 B is the smallest a
// region can be, which is why the stack guard is exactly that size.
#define MPU_SIZE_32B        (4U)                                            // 2^5
#define MPU_SIZE_256B       (7U)                                            // 2^8, the null-pointer trap at region 0
#define MPU_SIZE_32KB       (14U)                                           // 2^15, CCMRAM
#define MPU_SIZE_128KB      (16U)                                           // 2^17, smallest legal cover for 80K of SRAM1
#define MPU_SIZE_512KB      (18U)                                           // 2^19, flash
#define MPU_SIZE_512MB      (28U)                                           // 2^29, the peripheral block

// Access permission encodings for MPU_RASR_AP().
#define MPU_AP_NONE         (0x0U)                                          // no access either way -- what the stack guard uses
#define MPU_AP_PRIV_RW      (0x1U)                                          // privileged read/write, unprivileged none
#define MPU_AP_PRIV_RW_RO   (0x2U)                                          // privileged read/write, unprivileged read only
#define MPU_AP_FULL         (0x3U)                                          // read/write for both
#define MPU_AP_PRIV_RO      (0x5U)                                          // privileged read only, unprivileged none
#define MPU_AP_RO           (0x6U)                                          // read only for both

// The three memory types this project needs, as TEX/C/B/S combinations.
#define MPU_ATTR_FLASH      (MPU_RASR_TEX(0) | MPU_RASR_C)                                  // normal, cacheable: internal flash
#define MPU_ATTR_SRAM       (MPU_RASR_TEX(0) | MPU_RASR_C | MPU_RASR_B | MPU_RASR_S)        // normal, cacheable, bufferable, shared: internal SRAM
#define MPU_ATTR_DEVICE     (MPU_RASR_TEX(0) | MPU_RASR_B | MPU_RASR_S)                     // device, shared: peripherals, no speculation

#endif // CORE_ARMV7M_H